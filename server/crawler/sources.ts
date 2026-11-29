import Bottleneck from 'bottleneck';
import type { ScoutConfig } from '../config';
import { assertSafeExternalUrl } from '../security/ssrf';

export interface DiscoveredStoreCandidate {
  sourceType: 'osm_overpass' | 'seed_url' | 'search_api';
  sourceName: string;
  sourceUrl: string;
  externalId?: string;
  reliabilityScore: number;
  name: string;
  website?: string | null;
  country?: string | null;
  province?: string | null;
  city?: string | null;
  district?: string | null;
  ward?: string | null;
  fullAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coordinatePrecision: 'exact_storefront' | 'approximate_area' | 'none';
  osmUrl?: string | null;
  openingHoursRaw?: string | null;
  phone?: string | null;
  email?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  osmTags?: Record<string, string>;
  rawPayload?: Record<string, unknown>;
}

export interface DiscoverySourceAdapter {
  readonly id: string;
  readonly name: string;
  isAvailable(config: ScoutConfig): boolean;
  discover(params: {
    country: string;
    city: string;
    categories: string[];
    keywords: string[];
    seedUrls: string[];
    maxResults: number;
    config: ScoutConfig;
  }): Promise<DiscoveredStoreCandidate[]>;
}

// Strict 1 req/sec limiter for Nominatim & Overpass politeness policy
const osmLimiter = new Bottleneck({ minTime: 1100, maxConcurrent: 1 });

export function normalizeCountryName(raw: string | null | undefined, fallback?: string): string | null {
  const val = (raw || fallback || '').trim();
  if (!val) return null;
  const lower = val.toLowerCase();
  if (['việt nam', 'viet nam', 'vn', 'vietnam'].includes(lower)) return 'Vietnam';
  if (['日本', 'jp', 'japan'].includes(lower)) return 'Japan';
  if (['대한민국', 'south korea', 'korea', 'kr'].includes(lower)) return 'South Korea';
  if (['ประเทศไทย', 'thailand', 'th'].includes(lower)) return 'Thailand';
  return val;
}

export function normalizeCityName(raw: string | null | undefined, fallback?: string): string | null {
  const val = (raw || fallback || '').trim();
  if (!val) return null;
  const lower = val.toLowerCase();
  if (
    lower.includes('hồ chí minh') ||
    lower.includes('ho chi minh') ||
    lower === 'hcmc' ||
    lower === 'saigon' ||
    lower === 'sài gòn'
  ) {
    return 'Ho Chi Minh City';
  }
  if (lower === 'hà nội' || lower === 'thành phố hà nội' || lower === 'ha noi') return 'Hanoi';
  if (lower === 'đà nẵng' || lower === 'thành phố đà nẵng') return 'Da Nang';
  return val;
}

export async function geocodeCityBounds(
  city: string,
  country: string,
  userAgent: string
): Promise<{ lat: number; lon: number; bbox: [number, number, number, number]; displayName: string } | null> {
  return osmLimiter.schedule(async () => {
    const query = encodeURIComponent(`${city}, ${country}`);
    const url = `https://nominatim.openstreetmap.org/search?q=${query}&format=jsonv2&limit=1`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Array<{
        lat: string;
        lon: string;
        boundingbox: [string, string, string, string];
        display_name: string;
      }>;
      if (!data.length) return null;
      const item = data[0];
      const lat = Number(item.lat);
      const lon = Number(item.lon);
      // Narrow search radius to ~4km around city center for fast, reliable Overpass queries
      const delta = 0.035;
      return {
        lat,
        lon,
        bbox: [lat - delta, lon - delta, lat + delta, lon + delta],
        displayName: item.display_name,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  });
}

export async function geocodeAddressNominatim(
  address: string,
  city: string | null,
  country: string | null,
  userAgent: string
): Promise<{
  lat: number;
  lng: number;
  precision: 'exact_storefront' | 'approximate_area';
  displayName: string;
  osmUrl: string | null;
} | null> {
  return osmLimiter.schedule(async () => {
    const q = [address, city, country].filter(Boolean).join(', ');
    if (q.length < 5) return null;
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&addressdetails=1&limit=1`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Array<{
        lat: string;
        lon: string;
        display_name: string;
        osm_type?: string;
        osm_id?: number;
        class?: string;
        type?: string;
      }>;
      if (!data.length) return null;
      const first = data[0];
      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const isExact = ['house', 'building', 'shop', 'clothes', 'boutique'].includes(first.type || '') || first.class === 'shop';
      const osmUrl =
        first.osm_type && first.osm_id
          ? `https://www.openstreetmap.org/${first.osm_type}/${first.osm_id}`
          : null;
      return {
        lat,
        lng,
        precision: isExact ? 'exact_storefront' : 'approximate_area',
        displayName: first.display_name,
        osmUrl,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  });
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export class OpenStreetMapOverpassAdapter implements DiscoverySourceAdapter {
  readonly id = 'osm_overpass';
  readonly name = 'OpenStreetMap Overpass API';

  isAvailable(): boolean {
    return true;
  }

  async discover(params: {
    country: string;
    city: string;
    categories: string[];
    keywords: string[];
    seedUrls: string[];
    maxResults: number;
    config: ScoutConfig;
  }): Promise<DiscoveredStoreCandidate[]> {
    const geo = await geocodeCityBounds(params.city, params.country, params.config.userAgent);
    if (!geo) return [];

    const [south, west, north, east] = geo.bbox;
    const limit = Math.min(40, Math.max(5, params.maxResults));
    const overpassQuery = `
[out:json][timeout:18];
(
  node["shop"~"^(clothes|boutique|second_hand|fashion|shoes|vintage|tailor)$"]["name"](${south},${west},${north},${east});
  way["shop"~"^(clothes|boutique|second_hand|fashion|shoes|vintage|tailor)$"]["name"](${south},${west},${north},${east});
);
out center ${limit};
`.trim();

    let elements: Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }> = [];

    for (const endpoint of OVERPASS_ENDPOINTS) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': params.config.userAgent,
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const payload = (await res.json()) as { elements?: typeof elements };
        if (Array.isArray(payload.elements) && payload.elements.length > 0) {
          elements = payload.elements;
          break;
        }
      } catch {
        // Try fallback Overpass mirror or Nominatim bounded shop query
      } finally {
        clearTimeout(timeout);
      }
    }

    const candidates: DiscoveredStoreCandidate[] = [];
    const seenIds = new Set<string>();

    // Prefer stores that have websites, addresses, or rich fashion tags
    elements.sort((a, b) => {
      const score = (e: typeof a) =>
        (e.tags?.website || e.tags?.['contact:website'] ? 4 : 0) +
        (e.tags?.['addr:street'] ? 2 : 0) +
        (e.tags?.opening_hours ? 1 : 0) +
        (e.tags?.phone || e.tags?.['contact:phone'] ? 1 : 0);
      return score(b) - score(a);
    });

    for (const el of elements.slice(0, params.maxResults)) {
      const tags = el.tags || {};
      const name = tags.name?.trim();
      if (!name) continue;

      const extId = `osm:${el.type}:${el.id}`;
      if (seenIds.has(extId)) continue;
      seenIds.add(extId);

      const lat = el.lat ?? el.center?.lat ?? null;
      const lng = el.lon ?? el.center?.lon ?? null;
      const streetParts = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
      const district = tags['addr:suburb'] || tags['addr:district'] || tags['addr:quarter'] || null;
      const city = normalizeCityName(tags['addr:city'], params.city);
      const country = normalizeCountryName(tags['addr:country'], params.country);
      const fullAddress =
        tags['addr:full'] ||
        [streetParts, district, city, country].filter(Boolean).join(', ') ||
        null;

      let website = tags.website || tags['contact:website'] || tags.url || null;
      if (website && !/^https?:\/\//i.test(website)) {
        website = `https://${website}`;
      }

      const osmUrl = `https://www.openstreetmap.org/${el.type}/${el.id}`;
      candidates.push({
        sourceType: 'osm_overpass',
        sourceName: 'OpenStreetMap Overpass',
        sourceUrl: osmUrl,
        externalId: extId,
        reliabilityScore: 84,
        name,
        website,
        country,
        province: tags['addr:province'] || tags['addr:state'] || null,
        city,
        district,
        ward: tags['addr:neighbourhood'] || null,
        fullAddress,
        latitude: lat,
        longitude: lng,
        coordinatePrecision: lat !== null && lng !== null ? 'exact_storefront' : 'none',
        osmUrl,
        openingHoursRaw: tags.opening_hours || null,
        phone: tags.phone || tags['contact:phone'] || null,
        email: tags.email || tags['contact:email'] || null,
        instagramUrl: tags['contact:instagram'] || null,
        facebookUrl: tags['contact:facebook'] || null,
        osmTags: tags,
        rawPayload: { type: el.type, id: el.id, tags },
      });
    }

    // Automatic OpenStreetMap Nominatim bounded shop fallback when Overpass is congested
    if (candidates.length < Math.min(6, params.maxResults)) {
      const viewbox = `${west},${north},${east},${south}`;
      const shopQueries = ['[shop=second_hand]', '[shop=boutique]', '[shop=clothes]', 'vintage'];
      for (const q of shopQueries) {
        if (candidates.length >= params.maxResults) break;
        const items = await osmLimiter.schedule(async () => {
          const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&addressdetails=1&extratags=1&viewbox=${viewbox}&bounded=1&limit=12`;
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 9000);
          try {
            const res = await fetch(url, {
              headers: { 'User-Agent': params.config.userAgent, Accept: 'application/json' },
              signal: controller.signal,
            });
            if (!res.ok) return [];
            return (await res.json()) as Array<{
              osm_type: string;
              osm_id: number;
              name?: string;
              category?: string;
              type?: string;
              lat: string;
              lon: string;
              display_name: string;
              address?: Record<string, string>;
              extratags?: Record<string, string> | null;
            }>;
          } catch {
            return [];
          } finally {
            clearTimeout(timeout);
          }
        });

        for (const item of items) {
          if (candidates.length >= params.maxResults) break;
          const name = item.name?.trim();
          if (!name || item.category !== 'shop') continue;
          if (!['clothes', 'boutique', 'second_hand', 'fashion', 'shoes', 'vintage', 'tailor'].includes(item.type || '')) {
            continue;
          }
          const extId = `osm:${item.osm_type}:${item.osm_id}`;
          if (seenIds.has(extId)) continue;
          seenIds.add(extId);

          const addr = item.address || {};
          const extra = item.extratags || {};
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          const street = [addr.house_number, addr.road].filter(Boolean).join(' ');
          const district = addr.suburb || addr.city_district || addr.quarter || null;
          const city = normalizeCityName(addr.city || addr.town, params.city);
          const country = normalizeCountryName(addr.country, params.country);
          const fullAddress =
            [street, district, city, country].filter(Boolean).join(', ') || item.display_name;

          let website = extra.website || extra['contact:website'] || extra.url || null;
          if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;

          const osmUrl = `https://www.openstreetmap.org/${item.osm_type}/${item.osm_id}`;
          candidates.push({
            sourceType: 'osm_overpass',
            sourceName: 'OpenStreetMap Nominatim',
            sourceUrl: osmUrl,
            externalId: extId,
            reliabilityScore: 84,
            name,
            website,
            country,
            province: addr.state || null,
            city,
            district,
            ward: addr.neighbourhood || addr.quarter || null,
            fullAddress,
            latitude: Number.isFinite(lat) ? lat : null,
            longitude: Number.isFinite(lng) ? lng : null,
            coordinatePrecision: Number.isFinite(lat) && Number.isFinite(lng) ? 'exact_storefront' : 'none',
            osmUrl,
            openingHoursRaw: extra.opening_hours || null,
            phone: extra.phone || extra['contact:phone'] || null,
            email: extra.email || extra['contact:email'] || null,
            instagramUrl: extra['contact:instagram'] || null,
            facebookUrl: extra['contact:facebook'] || null,
            osmTags: { shop: item.type || 'clothes', ...extra },
            rawPayload: { osm_type: item.osm_type, osm_id: item.osm_id, address: addr, extratags: extra },
          });
        }
      }
    }

    return candidates;
  }
}

export class SeedUrlAdapter implements DiscoverySourceAdapter {
  readonly id = 'seed_url';
  readonly name = 'Official & Directory Seed URLs';

  isAvailable(): boolean {
    return true;
  }

  async discover(params: {
    country: string;
    city: string;
    seedUrls: string[];
    maxResults: number;
  }): Promise<DiscoveredStoreCandidate[]> {
    const results: DiscoveredStoreCandidate[] = [];
    for (const raw of params.seedUrls.slice(0, params.maxResults)) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      try {
        const safeUrl = await assertSafeExternalUrl(trimmed);
        const hostName = safeUrl.hostname.replace(/^www\./i, '');
        const label = hostName
          .split('.')[0]
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());

        results.push({
          sourceType: 'seed_url',
          sourceName: 'Official Seed Website',
          sourceUrl: safeUrl.toString(),
          reliabilityScore: 88,
          name: label,
          website: safeUrl.toString(),
          country: params.country || null,
          city: params.city || null,
          coordinatePrecision: 'none',
        });
      } catch {
        // Ignore unsafe/invalid seed URLs
      }
    }
    return results;
  }
}

export class ConfigurableSearchAdapter implements DiscoverySourceAdapter {
  readonly id = 'search_api';
  readonly name = 'Search Provider API (Brave / Serper / Custom)';

  isAvailable(config: ScoutConfig): boolean {
    return Boolean(config.braveSearchApiKey || config.serperApiKey || config.customSearchEndpoint);
  }

  async discover(params: {
    country: string;
    city: string;
    keywords: string[];
    maxResults: number;
    config: ScoutConfig;
  }): Promise<DiscoveredStoreCandidate[]> {
    const { config } = params;
    const query = params.keywords[0] || `independent fashion boutique ${params.city}`;
    const results: DiscoveredStoreCandidate[] = [];

    if (config.braveSearchApiKey) {
      const res = await fetch(
        `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${Math.min(10, params.maxResults)}`,
        {
          headers: {
            Accept: 'application/json',
            'X-Subscription-Token': config.braveSearchApiKey,
          },
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          web?: { results?: Array<{ title: string; url: string; description?: string }> };
        };
        for (const item of json.web?.results || []) {
          try {
            const u = await assertSafeExternalUrl(item.url);
            results.push({
              sourceType: 'search_api',
              sourceName: 'Brave Search API',
              sourceUrl: u.toString(),
              reliabilityScore: 72,
              name: item.title.split(/[|\-–—]/)[0].trim() || u.hostname,
              website: u.toString(),
              country: params.country,
              city: params.city,
              coordinatePrecision: 'none',
              rawPayload: { title: item.title, description: item.description },
            });
          } catch {
            // Skip unsafe URLs
          }
        }
      }
    } else if (config.serperApiKey) {
      const res = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': config.serperApiKey,
        },
        body: JSON.stringify({ q: query, num: Math.min(10, params.maxResults) }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          organic?: Array<{ title: string; link: string; snippet?: string }>;
        };
        for (const item of json.organic || []) {
          try {
            const u = await assertSafeExternalUrl(item.link);
            results.push({
              sourceType: 'search_api',
              sourceName: 'Serper Search API',
              sourceUrl: u.toString(),
              reliabilityScore: 74,
              name: item.title.split(/[|\-–—]/)[0].trim() || u.hostname,
              website: u.toString(),
              country: params.country,
              city: params.city,
              coordinatePrecision: 'none',
              rawPayload: { title: item.title, snippet: item.snippet },
            });
          } catch {
            // Skip
          }
        }
      }
    }

    return results.slice(0, params.maxResults);
  }
}

export function getRegisteredSourceAdapters(): DiscoverySourceAdapter[] {
  return [
    new SeedUrlAdapter(),
    new OpenStreetMapOverpassAdapter(),
    new ConfigurableSearchAdapter(),
  ];
}
