function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
}

export function addressKey(value: string): string {
  return fold(value).replace(/\b(?:thanh pho|tp|phuong)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function searchText(value: string): string {
  return fold(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function explicitCity(address: string): string | null {
  const text = searchText(address);
  if (/\b(ho chi minh|sai gon|hcmc|tp\s*hcm)\b/.test(text)) return 'Ho Chi Minh City';
  if (/\b(dong nai|bien hoa)\b/.test(text)) return 'Đồng Nai';
  if (/\b(can tho)\b/.test(text)) return 'Cần Thơ';
  if (/\b(ha noi|hanoi)\b/.test(text)) return 'Hà Nội';
  if (/\b(da nang)\b/.test(text)) return 'Đà Nẵng';
  return null;
}

export function isStoreDescription(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length < 8) return false;
  return !/trang gioi thieu giup khach hang|hay cung cap thong tin cu the ve viec kinh doanh|access google (drive|sites) with a google account|your about page is where/i.test(searchText(value));
}

export function sameCrawlHost(a: string, b: string): boolean {
  return new URL(a).hostname.replace(/^www\./, '') === new URL(b).hostname.replace(/^www\./, '');
}

export function classifyCrawlLink(path: string, label = '') {
  const value = fold(path + ' ' + label).replace(/[\s_]+/g, '-');
  if (/\b(he-thong-cua-hang|cua-hang|chi-nhanh|store-locator|stores|locations?|branches?|showrooms?|stockists?)\b/.test(value)) return 'locations' as const;
  if (/\b(contact|lien-he|reach-us|support)\b/.test(value)) return 'contact' as const;
  if (/\b(about|story|gioi-thieu|our-story|brand)\b/.test(value)) return 'about' as const;
  if (/\b(collections?|lookbook|new-arrivals|bo-suu-tap)\b/.test(value)) return 'collections' as const;
  return null;
}

export function crawlLinkPriority(kind: string): number {
  return kind === 'locations' || kind === 'branches' ? 0 : kind === 'contact' ? 1 : kind === 'about' ? 2 : 3;
}

export function mapPoint(raw: string, base: string) {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) ||
    !/(^|\.)(google\.com|google\.com\.vn)$/.test(url.hostname) ||
    !url.pathname.startsWith('/maps')) return null;

  const pb = url.searchParams.get('pb') || '';
  const pin = pb.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  const query = (url.searchParams.get('query') || url.searchParams.get('q') || '')
    .match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);
  const center = pb.match(/!2d(-?\d+(?:\.\d+)?)!3d(-?\d+(?:\.\d+)?)/);
  if (!pin && !query && !center) return null;
  const lat = Number(pin?.[1] ?? query?.[1] ?? center?.[2]);
  const lng = Number(pin?.[2] ?? query?.[2] ?? center?.[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, url: url.href, precision: pin || query ? 'exact_storefront' as const : 'approximate_area' as const };
}

export function isAccessPage(html: string): boolean {
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '';
  return /captcha|access denied|verify (?:that )?you are human|đăng nhập|sign in|log in|just a moment/i.test(title) ||
    /<input\b[^>]*\btype\s*=\s*["']?password\b/i.test(html.slice(0, 20_000)) && /<form\b[^>]*(login|signin|sign-in)\b/i.test(html.slice(0, 20_000));
}
