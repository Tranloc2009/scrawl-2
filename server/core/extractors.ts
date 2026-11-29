import * as cheerio from 'cheerio';
import { XMLParser } from 'fast-xml-parser';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { addressKey, classifyCrawlLink, crawlLinkPriority, explicitCity, isStoreDescription, mapPoint, sameCrawlHost } from './branchDiscovery';

export type SocialPlatform =
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'zalo'
  | 'whatsapp'
  | 'youtube'
  | 'pinterest'
  | 'threads'
  | 'other';

export type ContactType =
  | 'store_phone'
  | 'customer_support'
  | 'sales_hotline'
  | 'whatsapp'
  | 'zalo'
  | 'business_email';

export type ShoppingChannelType =
  | 'official_website'
  | 'online_ordering'
  | 'shopee'
  | 'tiktok_shop'
  | 'lazada'
  | 'instagram_shop'
  | 'marketplace_other';

export type ImageCategory =
  | 'storefront'
  | 'interior'
  | 'product'
  | 'collection'
  | 'lifestyle'
  | 'logo'
  | 'cover';

export interface ExtractedSocialLink {
  platform: SocialPlatform;
  handle: string | null;
  url: string;
  sourceUrl: string;
  confidenceLevel: number;
}

export interface ExtractedContact {
  contactType: ContactType;
  rawValue: string;
  normalizedValue: string;
  countryCode: string | null;
  sourceUrl: string;
  snippet: string;
  confidenceLevel: number;
}

export interface ExtractedShoppingChannel {
  channelType: ShoppingChannelType;
  channelName: string;
  url: string;
  sourceUrl: string;
  confidenceLevel: number;
}

export interface ExtractedLocation {
  mapUrl?: string;
  branchName: string | null;
  address: string;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  openingHours: string | null;
  coordinatePrecision: 'exact_storefront' | 'approximate_area' | 'none';
  sourceUrl: string;
  evidenceType: string;
  confidenceLevel: number;
}

export interface ExtractedImageCandidate {
  url: string;
  sourcePageUrl: string;
  altText: string | null;
  caption: string | null;
  imageType: ImageCategory;
  sourceKind: 'json_ld' | 'og_image' | 'twitter_image' | 'gallery_img';
  priority: number;
}

export interface SubpageLink {
  url: string;
  pageType: 'about' | 'contact' | 'locations' | 'collections' | 'branches' | 'other';
}

export interface PageExtractionResult {
  url: string;
  canonicalUrl: string | null;
  title: string | null;
  siteName: string | null;
  description: string | null;
  priceRange: string | null;
  openingHoursRaw: string | null;
  brandsCarried: string[];
  services: string[];
  deliveryInfo: string | null;
  onlineShoppingAvailable: boolean;
  pageTextExcerpt: string;
  subpages: SubpageLink[];
  socialLinks: ExtractedSocialLink[];
  contacts: ExtractedContact[];
  shoppingChannels: ExtractedShoppingChannel[];
  locations: ExtractedLocation[];
  images: ExtractedImageCandidate[];
  fieldEvidence: Array<{ fieldName: string; fieldValue: string; method: string; confidence: number }>;
  looksJsRendered: boolean;
}

const SOCIAL_PATTERNS: Array<{
  platform: SocialPlatform;
  hostMatch: RegExp;
  handleExtract: (u: URL) => string | null;
}> = [
  {
    platform: 'instagram',
    hostMatch: /(^|\.)instagram\.com$/i,
    handleExtract: (u) => {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      if (!seg || ['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'share'].includes(seg.toLowerCase())) {
        return null;
      }
      return seg.replace(/^@/, '');
    },
  },
  {
    platform: 'facebook',
    hostMatch: /(^|\.)(facebook\.com|fb\.com)$/i,
    handleExtract: (u) => {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      if (!seg || ['sharer', 'sharer.php', 'share', 'dialog', 'plugins', 'tr'].includes(seg.toLowerCase())) {
        return null;
      }
      return seg;
    },
  },
  {
    platform: 'tiktok',
    hostMatch: /(^|\.)tiktok\.com$/i,
    handleExtract: (u) => {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      if (!seg || ['discover', 'tag', 'music'].includes(seg.toLowerCase())) return null;
      return seg.replace(/^@/, '');
    },
  },
  {
    platform: 'zalo',
    hostMatch: /(^|\.)(zalo\.me|oa\.zalo\.me)$/i,
    handleExtract: (u) => u.pathname.split('/').filter(Boolean)[0] || null,
  },
  {
    platform: 'whatsapp',
    hostMatch: /(^|\.)(wa\.me|api\.whatsapp\.com|whatsapp\.com)$/i,
    handleExtract: (u) => u.pathname.split('/').filter(Boolean)[0] || u.searchParams.get('phone'),
  },
  {
    platform: 'youtube',
    hostMatch: /(^|\.)(youtube\.com|youtu\.be)$/i,
    handleExtract: (u) => {
      const segs = u.pathname.split('/').filter(Boolean);
      if (!segs.length || segs[0] === 'watch') return null;
      return segs[0].startsWith('@') ? segs[0].slice(1) : segs[1] || segs[0];
    },
  },
  {
    platform: 'pinterest',
    hostMatch: /(^|\.)pinterest\.(com|co\.uk|jp|fr)$/i,
    handleExtract: (u) => {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      if (!seg || ['pin', 'search'].includes(seg.toLowerCase())) return null;
      return seg;
    },
  },
  {
    platform: 'threads',
    hostMatch: /(^|\.)threads\.net$/i,
    handleExtract: (u) => {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg ? seg.replace(/^@/, '') : null;
    },
  },
];

const MARKETPLACE_PATTERNS: Array<{ type: ShoppingChannelType; name: string; hostRegex: RegExp }> = [
  { type: 'shopee', name: 'Shopee', hostRegex: /(^|\.)shopee\.(vn|sg|co\.th|com\.my|ph|co\.id|tw|com)$/i },
  { type: 'lazada', name: 'Lazada', hostRegex: /(^|\.)lazada\.(vn|sg|co\.th|com\.my|com\.ph|co\.id)$/i },
  { type: 'tiktok_shop', name: 'TikTok Shop', hostRegex: /(^|\.)shop\.tiktok\.com$/i },
];

export function resolveSafeUrl(href: string | undefined, baseUrl: string): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('data:') || trimmed.startsWith('#')) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    resolved.hash = '';
    return resolved.toString();
  } catch {
    return null;
  }
}

export function normalizePhoneNumber(
  raw: string,
  defaultCountry?: CountryCode
): { e164: string; countryCode: string | null } | null {
  const cleaned = raw.replace(/[^\d+()\s.-]/g, '').trim();
  if (cleaned.replace(/\D/g, '').length < 8 || cleaned.replace(/\D/g, '').length > 15) {
    return null;
  }
  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
  if (parsed && parsed.isPossible()) {
    return {
      e164: parsed.number,
      countryCode: parsed.country || defaultCountry || null,
    };
  }
  return null;
}

export function inferCountryCodeFromHint(country?: string | null): CountryCode | undefined {
  if (!country) return undefined;
  const c = country.toLowerCase();
  if (c.includes('vietnam') || c.includes('việt nam') || c === 'vn') return 'VN';
  if (c.includes('japan') || c === 'jp') return 'JP';
  if (c.includes('thailand') || c === 'th') return 'TH';
  if (c.includes('korea') || c === 'kr') return 'KR';
  if (c.includes('singapore') || c === 'sg') return 'SG';
  if (c.includes('united states') || c === 'us' || c === 'usa') return 'US';
  if (c.includes('united kingdom') || c === 'uk' || c === 'gb') return 'GB';
  if (c.includes('france') || c === 'fr') return 'FR';
  if (c.includes('germany') || c === 'de') return 'DE';
  if (c.includes('australia') || c === 'au') return 'AU';
  return undefined;
}

export function classifyImageType(params: {
  url: string;
  altText?: string | null;
  caption?: string | null;
  pageUrl?: string;
  sourceKind?: string;
}): ImageCategory {
  const haystack = `${params.url} ${params.altText || ''} ${params.caption || ''} ${params.pageUrl || ''}`.toLowerCase();

  if (/\b(logo|brandmark|wordmark|favicon|apple-touch-icon)\b/.test(haystack)) return 'logo';
  if (/\b(storefront|facade|exterior|outside|entrance|street-view|shopfront|mặt tiền)\b/.test(haystack)) return 'storefront';
  if (/\b(interior|inside|showroom|space|boutique-interior|store-view|rack|racks|fitting|không gian)\b/.test(haystack)) return 'interior';
  if (/\b(lookbook|collection|campaign|season|fw2|ss2|capsule|editorial|bộ sưu tập)\b/.test(haystack)) return 'collection';
  if (/\b(lifestyle|outfit|streetstyle|wearing|model|styled|phong cách)\b/.test(haystack)) return 'lifestyle';
  if (params.sourceKind === 'og_image' || params.sourceKind === 'twitter_image') return 'cover';
  return 'product';
}

function isLikelyIconOrTrackingUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.endsWith('.svg') ||
    lower.endsWith('.ico') ||
    /favicon|sprite|pixel|tracking|analytics|spacer|blank\.gif|1x1|badge|payment|visa|mastercard|paypal/.test(lower)
  );
}

export function parseSitemapXml(xmlText: string): string[] {
  const parser = new XMLParser({ ignoreAttributes: true });
  try {
    const parsed = parser.parse(xmlText);
    const urls: string[] = [];
    const urlset = parsed?.urlset?.url;
    if (Array.isArray(urlset)) {
      for (const item of urlset) {
        if (typeof item?.loc === 'string') urls.push(item.loc.trim());
      }
    } else if (urlset && typeof urlset.loc === 'string') {
      urls.push(urlset.loc.trim());
    }
    return urls.slice(0, 50);
  } catch {
    return [];
  }
}

function extractJsonLdObjects($: cheerio.CheerioAPI): Array<Record<string, unknown>> {
  const results: Array<Record<string, unknown>> = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length) {
        const item = stack.shift();
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        if (Array.isArray(obj['@graph'])) {
          for (const g of obj['@graph']) stack.push(g);
        } else {
          results.push(obj);
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });
  return results;
}

export function extractPageIntelligence(
  html: string,
  pageUrl: string,
  countryHint?: string | null
): PageExtractionResult {
  const $ = cheerio.load(html);
  const parsedBase = new URL(pageUrl);
  const defaultCountry = inferCountryCodeFromHint(countryHint);

  const canonicalRaw = $('link[rel="canonical"]').attr('href');
  const canonicalUrl = resolveSafeUrl(canonicalRaw, pageUrl);

  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() || null;
  const ogSiteName = $('meta[property="og:site_name"]').attr('content')?.trim() || null;
  const docTitle = $('title').first().text().trim() || null;
  const title = ogTitle || docTitle;

  const ogDesc = $('meta[property="og:description"]').attr('content')?.trim() || null;
  const metaDesc = $('meta[name="description"]').attr('content')?.trim() || null;
  let description = [ogDesc, metaDesc].find(isStoreDescription) || null;

  const fieldEvidence: Array<{ fieldName: string; fieldValue: string; method: string; confidence: number }> = [];
  if (canonicalUrl) {
    fieldEvidence.push({ fieldName: 'canonical_url', fieldValue: canonicalUrl, method: 'html_canonical', confidence: 95 });
  }
  if (description) {
    fieldEvidence.push({ fieldName: 'description', fieldValue: description.slice(0, 240), method: description === ogDesc ? 'open_graph' : 'meta_description', confidence: 82 });
  }

  const socialMap = new Map<string, ExtractedSocialLink>();
  const contactMap = new Map<string, ExtractedContact>();
  const shoppingMap = new Map<string, ExtractedShoppingChannel>();
  const locations: ExtractedLocation[] = [];
  const imageMap = new Map<string, ExtractedImageCandidate>();
  const subpageMap = new Map<string, SubpageLink>();
  const brandsSet = new Set<string>();
  const servicesSet = new Set<string>();

  let priceRange: string | null = null;
  let openingHoursRaw: string | null = null;
  let deliveryInfo: string | null = null;
  let onlineShoppingAvailable = false;

  const addSocialUrl = (rawUrl: string, confidenceLevel: number) => {
    const resolved = resolveSafeUrl(rawUrl, pageUrl);
    if (!resolved) return;
    try {
      const u = new URL(resolved);
      for (const p of SOCIAL_PATTERNS) {
        if (p.hostMatch.test(u.hostname)) {
          const handle = p.handleExtract(u);
          if (!handle && p.platform !== 'zalo' && p.platform !== 'whatsapp') return;
          const cleanUrl = `${u.protocol}//${u.hostname}${u.pathname}`.replace(/\/+$/, '');
          const key = `${p.platform}:${cleanUrl.toLowerCase()}`;
          if (!socialMap.has(key)) {
            socialMap.set(key, {
              platform: p.platform,
              handle,
              url: cleanUrl,
              sourceUrl: pageUrl,
              confidenceLevel,
            });
          }
          if (p.platform === 'whatsapp' && handle) {
            const norm = normalizePhoneNumber(handle, defaultCountry);
            if (norm) {
              contactMap.set(`whatsapp:${norm.e164}`, {
                contactType: 'whatsapp',
                rawValue: handle,
                normalizedValue: norm.e164,
                countryCode: norm.countryCode,
                sourceUrl: pageUrl,
                snippet: `WhatsApp link: ${cleanUrl}`,
                confidenceLevel: 85,
              });
            }
          }
          if (p.platform === 'zalo' && handle && /^\+?\d{8,14}$/.test(handle)) {
            const norm = normalizePhoneNumber(handle, defaultCountry || 'VN');
            if (norm) {
              contactMap.set(`zalo:${norm.e164}`, {
                contactType: 'zalo',
                rawValue: handle,
                normalizedValue: norm.e164,
                countryCode: norm.countryCode,
                sourceUrl: pageUrl,
                snippet: `Zalo link: ${cleanUrl}`,
                confidenceLevel: 85,
              });
            }
          }
          return;
        }
      }
    } catch {
      // ignore invalid
    }
  };

  const addImageCandidate = (
    rawUrl: string | undefined,
    sourceKind: ExtractedImageCandidate['sourceKind'],
    altText?: string | null,
    caption?: string | null,
    priority = 50
  ) => {
    const resolved = resolveSafeUrl(rawUrl, pageUrl);
    if (!resolved || isLikelyIconOrTrackingUrl(resolved)) return;
    if (imageMap.has(resolved)) return;
    imageMap.set(resolved, {
      url: resolved,
      sourcePageUrl: pageUrl,
      altText: altText?.trim() || null,
      caption: caption?.trim() || null,
      imageType: classifyImageType({ url: resolved, altText, caption, pageUrl, sourceKind }),
      sourceKind,
      priority,
    });
  };

  // 1. Open Graph & Twitter Images
  const ogImg = $('meta[property="og:image"]').attr('content');
  const ogImgAlt = $('meta[property="og:image:alt"]').attr('content') || title;
  if (ogImg) addImageCandidate(ogImg, 'og_image', ogImgAlt, null, 95);

  const twitterImg = $('meta[name="twitter:image"]').attr('content') || $('meta[property="twitter:image"]').attr('content');
  if (twitterImg) addImageCandidate(twitterImg, 'twitter_image', title, null, 85);

  // 2. Schema.org JSON-LD Extraction
  const jsonLdItems = extractJsonLdObjects($);
  for (const item of jsonLdItems) {
    const typeRaw = item['@type'];
    const types = Array.isArray(typeRaw) ? typeRaw.map(String) : typeRaw ? [String(typeRaw)] : [];
    const isStoreEntity = types.some((t) =>
      /Store|LocalBusiness|ClothingStore|Organization|Boutique|ShoppingCenter/i.test(t)
    );

    if (typeof item.description === 'string' && (!description || item.description.length > description.length)) {
      description = item.description.trim();
      fieldEvidence.push({ fieldName: 'description', fieldValue: description.slice(0, 240), method: 'json_ld', confidence: 92 });
    }

    if (typeof item.priceRange === 'string' && item.priceRange.trim()) {
      priceRange = item.priceRange.trim();
      fieldEvidence.push({ fieldName: 'price_range', fieldValue: priceRange, method: 'json_ld', confidence: 90 });
    }

    if (typeof item.openingHours === 'string') {
      openingHoursRaw = item.openingHours.trim();
    } else if (Array.isArray(item.openingHours)) {
      openingHoursRaw = item.openingHours.map(String).join('; ');
    } else if (Array.isArray(item.openingHoursSpecification)) {
      const specs = item.openingHoursSpecification
        .map((s: Record<string, unknown>) => {
          const days = Array.isArray(s.dayOfWeek) ? s.dayOfWeek.join(',') : String(s.dayOfWeek || '');
          return `${days} ${s.opens || ''}-${s.closes || ''}`.trim();
        })
        .filter(Boolean);
      if (specs.length) openingHoursRaw = specs.join('; ');
    }

    if (Array.isArray(item.sameAs)) {
      for (const s of item.sameAs) {
        if (typeof s === 'string') addSocialUrl(s, 92);
      }
    } else if (typeof item.sameAs === 'string') {
      addSocialUrl(item.sameAs, 92);
    }

    if (typeof item.telephone === 'string') {
      const norm = normalizePhoneNumber(item.telephone, defaultCountry);
      if (norm) {
        contactMap.set(`store_phone:${norm.e164}`, {
          contactType: 'store_phone',
          rawValue: item.telephone.trim(),
          normalizedValue: norm.e164,
          countryCode: norm.countryCode,
          sourceUrl: pageUrl,
          snippet: `JSON-LD telephone: ${item.telephone}`,
          confidenceLevel: 94,
        });
      }
    }

    if (typeof item.email === 'string' && item.email.includes('@')) {
      const cleanEmail = item.email.replace(/^mailto:/i, '').trim().toLowerCase();
      contactMap.set(`business_email:${cleanEmail}`, {
        contactType: 'business_email',
        rawValue: cleanEmail,
        normalizedValue: cleanEmail,
        countryCode: null,
        sourceUrl: pageUrl,
        snippet: `JSON-LD email: ${cleanEmail}`,
        confidenceLevel: 94,
      });
    }

    const extractImgs = (val: unknown) => {
      if (typeof val === 'string') addImageCandidate(val, 'json_ld', String(item.name || title || ''), null, 90);
      else if (Array.isArray(val)) val.forEach(extractImgs);
      else if (val && typeof val === 'object' && typeof (val as Record<string, unknown>).url === 'string') {
        addImageCandidate(String((val as Record<string, unknown>).url), 'json_ld', String(item.name || title || ''), null, 90);
      }
    };
    if (item.image) extractImgs(item.image);
    if (item.photo) extractImgs(item.photo);

    if (isStoreEntity && item.address && typeof item.address === 'object') {
      const addr = item.address as Record<string, unknown>;
      const street = typeof addr.streetAddress === 'string' ? addr.streetAddress.trim() : '';
      const locality = typeof addr.addressLocality === 'string' ? addr.addressLocality.trim() : null;
      const region = typeof addr.addressRegion === 'string' ? addr.addressRegion.trim() : null;
      const country = typeof addr.addressCountry === 'string' ? addr.addressCountry.trim() : null;
      const fullAddr = [street, locality, region, country].filter(Boolean).join(', ');
      let lat: number | null = null;
      let lng: number | null = null;
      if (item.geo && typeof item.geo === 'object') {
        const geo = item.geo as Record<string, unknown>;
        const parsedLat = Number(geo.latitude);
        const parsedLng = Number(geo.longitude);
        if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng) && Math.abs(parsedLat) <= 90 && Math.abs(parsedLng) <= 180) {
          lat = parsedLat;
          lng = parsedLng;
        }
      }
      if (fullAddr.length >= 6) {
        locations.push({
          branchName: typeof item.name === 'string' ? item.name.trim() : null,
          address: fullAddr,
          country,
          province: region,
          city: locality,
          district: null,
          latitude: lat,
          longitude: lng,
          openingHours: openingHoursRaw,
          coordinatePrecision: lat !== null && lng !== null ? 'exact_storefront' : 'none',
          sourceUrl: pageUrl,
          evidenceType: 'json_ld_postal_address',
          confidenceLevel: 92,
        });
      }
    }
  }

  // 3. Anchor link scanning (subpages, social media, shopping channels, tel:, mailto:)
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    const linkText = $(el).text().trim();
    if (!href) return;

    if (href.toLowerCase().startsWith('tel:')) {
      const rawPhone = href.slice(4).trim();
      const norm = normalizePhoneNumber(rawPhone, defaultCountry);
      if (norm) {
        const lowerCtx = `${linkText} ${$(el).parent().text()}`.toLowerCase();
        const cType: ContactType = /hotline|sales|order|mua hàng/.test(lowerCtx)
          ? 'sales_hotline'
          : /support|care|cskh|service/.test(lowerCtx)
          ? 'customer_support'
          : 'store_phone';
        contactMap.set(`${cType}:${norm.e164}`, {
          contactType: cType,
          rawValue: rawPhone,
          normalizedValue: norm.e164,
          countryCode: norm.countryCode,
          sourceUrl: pageUrl,
          snippet: `tel link: ${linkText || rawPhone}`,
          confidenceLevel: 90,
        });
      }
      return;
    }

    if (href.toLowerCase().startsWith('mailto:')) {
      const email = href.slice(7).split('?')[0].trim().toLowerCase();
      if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) && !/example\.com|sentry|wixpress/.test(email)) {
        contactMap.set(`business_email:${email}`, {
          contactType: 'business_email',
          rawValue: email,
          normalizedValue: email,
          countryCode: null,
          sourceUrl: pageUrl,
          snippet: `mailto link: ${email}`,
          confidenceLevel: 90,
        });
      }
      return;
    }

    const resolved = resolveSafeUrl(href, pageUrl);
    if (!resolved) return;

    // Check social platforms
    addSocialUrl(resolved, 84);

    // Check shopping marketplaces
    try {
      const u = new URL(resolved);
      for (const mp of MARKETPLACE_PATTERNS) {
        if (mp.hostRegex.test(u.hostname)) {
          onlineShoppingAvailable = true;
          shoppingMap.set(`${mp.type}:${resolved}`, {
            channelType: mp.type,
            channelName: mp.name,
            url: resolved,
            sourceUrl: pageUrl,
            confidenceLevel: 88,
          });
        }
      }

      // Same-origin links: detect subpages and online store paths
      if (sameCrawlHost(u.href, parsedBase.href)) {
        if (/\/(shop|store|cart|checkout|products|collections|catalog|san-pham)/.test(u.pathname.toLowerCase())) {
          onlineShoppingAvailable = true;
          if (!shoppingMap.has(`online_ordering:${parsedBase.origin}/shop`) && /\/(shop|products|collections|san-pham)/.test(u.pathname.toLowerCase())) {
            shoppingMap.set(`online_ordering:${resolved}`, {
              channelType: 'online_ordering',
              channelName: 'Official Online Store',
              url: resolved,
              sourceUrl: pageUrl,
              confidenceLevel: 82,
            });
          }
        }

        const pageType = classifyCrawlLink(u.pathname, linkText);

        if (pageType && !subpageMap.has(resolved) && resolved !== pageUrl) {
          subpageMap.set(resolved, { url: resolved, pageType });
        }
      }
    } catch {
      // ignore invalid
    }
  });

  // Always register official website shopping channel if page is reachable
  shoppingMap.set(`official_website:${parsedBase.origin}`, {
    channelType: 'official_website',
    channelName: ogSiteName || parsedBase.hostname,
    url: canonicalUrl || parsedBase.origin,
    sourceUrl: pageUrl,
    confidenceLevel: 95,
  });

  // 4. Body text scanning for public emails, phones, delivery & services
  const bodyClone = $('body').clone();
  bodyClone.find('script, style, noscript, svg').remove();
  const visibleText = bodyClone.text().replace(/\s+/g, ' ').trim();

  const emailRegex = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
  const emailMatches = visibleText.match(emailRegex) || [];
  for (const rawEmail of emailMatches.slice(0, 6)) {
    const email = rawEmail.toLowerCase();
    if (/example\.com|domain\.com|email\.com|sentry|wixpress|\.png|\.jpg/.test(email)) continue;
    if (!contactMap.has(`business_email:${email}`)) {
      contactMap.set(`business_email:${email}`, {
        contactType: 'business_email',
        rawValue: email,
        normalizedValue: email,
        countryCode: null,
        sourceUrl: pageUrl,
        snippet: `Detected in page text: ${email}`,
        confidenceLevel: 76,
      });
    }
  }

  // Phone regex in contact/footer context
  const contactText = $('footer, [class*="contact"], [id*="contact"], [class*="address"], address')
    .text()
    .replace(/\s+/g, ' ');
  const phoneSourceText = contactText.length > 20 ? contactText : visibleText.slice(0, 4000);
  const phoneRegex = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}/g;
  const phoneMatches = phoneSourceText.match(phoneRegex) || [];
  for (const rawPhone of phoneMatches.slice(0, 10)) {
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 13) continue;
    // Skip years/dates like 2024-2026
    if (/^(19|20)\d{2}/.test(digits)) continue;
    const norm = normalizePhoneNumber(rawPhone, defaultCountry);
    if (norm && !contactMap.has(`store_phone:${norm.e164}`)) {
      contactMap.set(`store_phone:${norm.e164}`, {
        contactType: 'store_phone',
        rawValue: rawPhone.trim(),
        normalizedValue: norm.e164,
        countryCode: norm.countryCode,
        sourceUrl: pageUrl,
        snippet: `Found in footer/contact block: ${rawPhone.trim()}`,
        confidenceLevel: 72,
      });
    }
  }

  // Extract <address> tags
  $('address').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text.length >= 10 && text.length <= 240 && !locations.some((l) => l.address === text)) {
      locations.push({
        branchName: null,
        address: text,
        country: null,
        province: null,
        city: null,
        district: null,
        latitude: null,
        longitude: null,
        openingHours: openingHoursRaw,
        coordinatePrecision: 'none',
        sourceUrl: pageUrl,
        evidenceType: 'html_address_tag',
        confidenceLevel: 78,
      });
    }
  });

  // Read branch blocks whose address is labeled in the page markup.
  const addressElements = '[setting-id$="_address"], [itemprop="streetAddress"], [data-store-address], .store-address, .branch-address';
  $(addressElements).slice(0, 40).each((_, el) => {
    const field = $(el);
    const address = (field.attr('data-store-address') || field.text()).replace(/\s+/g, ' ').trim();
    if (address.length < 10 || address.length > 240 || !/\d/.test(address)) return;
    const parent = field.parent();
    const container = parent.find(addressElements).length === 1 ? parent : field;
    const setting = field.attr('setting-id');
    const name = container.find('[class$="panel-name"], [itemprop="name"], .branch-name, .store-name')
      .first().text().trim() || (setting ? $('[setting-id]').filter((_, node) =>
        [setting.replace(/_address$/, '_name'), setting.replace(/_address$/, '_title')].includes($(node).attr('setting-id') || '')
      ).first().text().trim() : '');
    const hours = container.find('[setting-id$="_hours"], [itemprop="openingHours"], .store-hours')
      .first().text().trim();
    let mapElements = container.find('iframe, a[href]').toArray();
    const panelNumber = container.attr('class')?.match(/(?:^|\s)[\w-]+--(\d+)(?:\s|$)/)?.[1];
    if (panelNumber && !container.find('iframe').length) {
      const mappedPanes = container.parent().parent().find('[class]').filter((_, element) =>
        ($(element).attr('class') || '').split(/\s+/).some((token) => token.endsWith('map--' + panelNumber))
      );
      if (mappedPanes.length === 1) mapElements = [...mapElements, ...mappedPanes.find('iframe, a[href]').toArray()];
    }
    const maps = mapElements.flatMap((node) => {
      const link = $(node).attr('data-src') || $(node).attr('src') || $(node).attr('href');
      const point = link ? mapPoint(link, pageUrl) : null;
      return point ? [point] : [];
    });
    const map = maps.length === 1 ? maps[0] : null;
    const key = addressKey(address);
    const previous = locations.findIndex((loc) => addressKey(loc.address) === key);
    if (previous >= 0 && (!map || locations[previous].coordinatePrecision === 'exact_storefront')) return;
    const location: ExtractedLocation = {
      branchName: name.slice(0, 120) || null, address, country: null, province: null, city: explicitCity(address),
      district: null, latitude: map?.lat ?? null, longitude: map?.lng ?? null,
      openingHours: hours || null, coordinatePrecision: map?.precision ?? 'none',
      mapUrl: map?.url, sourceUrl: pageUrl, evidenceType: map ? 'html_branch_map' : 'html_branch_address',
      confidenceLevel: map?.precision === 'exact_storefront' ? 90 : 77,
    };
    if (previous < 0) locations.push(location);
    else locations[previous] = location;
  });

  // Delivery & services signals
  const lowerBody = visibleText.toLowerCase();
  if (/worldwide shipping|international shipping|global shipping/.test(lowerBody)) {
    deliveryInfo = 'International shipping available';
    servicesSet.add('International Shipping');
  } else if (/nationwide delivery|free shipping|same-day delivery|giao hàng toàn quốc/.test(lowerBody)) {
    deliveryInfo = 'Domestic delivery available';
    servicesSet.add('Domestic Delivery');
  }
  if (/in-store pickup|click & collect|pick up in store/.test(lowerBody)) servicesSet.add('In-store Pickup');
  if (/alteration|tailoring|bespoke|made-to-measure/.test(lowerBody)) servicesSet.add('Tailoring & Alterations');
  if (/consignment|buy-sell-trade|ký gửi/.test(lowerBody)) servicesSet.add('Consignment');

  // 5. Gallery & content images (strictly real <img> tags on official page)
  $('img').each((_, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src') || $(el).attr('data-lazy-src');
    const alt = $(el).attr('alt') || null;
    const widthAttr = Number($(el).attr('width') || 0);
    const heightAttr = Number($(el).attr('height') || 0);
    if ((widthAttr > 0 && widthAttr < 160) || (heightAttr > 0 && heightAttr < 160)) return;
    const figcaption = $(el).closest('figure').find('figcaption').text().trim() || null;
    addImageCandidate(src, 'gallery_img', alt, figcaption, 65);
  });

  // Detect if the page looks like an empty JS SPA shell that would benefit from PlaywrightCrawler
  const looksJsRendered =
    visibleText.length < 180 &&
    ($('script[src]').length >= 3 || html.includes('__NEXT_DATA__') || html.includes('id="root"') || html.includes('id="app"'));

  const sortedImages = Array.from(imageMap.values())
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 12);

  return {
    url: pageUrl,
    canonicalUrl,
    title,
    siteName: ogSiteName,
    description,
    priceRange,
    openingHoursRaw,
    brandsCarried: Array.from(brandsSet),
    services: Array.from(servicesSet),
    deliveryInfo,
    onlineShoppingAvailable,
    pageTextExcerpt: visibleText.slice(0, 5000),
    subpages: Array.from(subpageMap.values())
      .sort((a, b) => crawlLinkPriority(a.pageType) - crawlLinkPriority(b.pageType)).slice(0, 16),
    socialLinks: Array.from(socialMap.values()),
    contacts: Array.from(contactMap.values()),
    shoppingChannels: Array.from(shoppingMap.values()),
    locations,
    images: sortedImages,
    fieldEvidence,
    looksJsRendered,
  };
}
