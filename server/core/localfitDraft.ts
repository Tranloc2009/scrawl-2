import { createHash } from 'node:crypto';
import type { ScoutDatabase } from '../db/database';
import { addressKey, explicitCity, isStoreDescription, searchText } from './branchDiscovery';
import { mapToLocalfitCategory } from './localfitExport';

type Location = {
  location_id: string;
  address: string;
  branch_name: string | null;
  district: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  coordinate_precision: string;
  opening_hours: string | null;
  source_url: string | null;
  maps_url: string | null;
};
type Source = { source_url: string | null };

function publicUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; }
}

function sourcedPrice(db: ScoutDatabase, storeId: string, value?: string | null) {
  if (!value) return undefined;
  const match = value.trim().match(/^(\d{1,3}(?:[.,]\d{3})+|\d{4,9})(?:\s*[–—-]\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,9}))?\s*(?:VND|VNĐ|₫|đ)$/i);
  if (!match) return undefined;
  const minVnd = Number(match[1].replace(/[.,]/g, ''));
  const maxVnd = Number((match[2] || match[1]).replace(/[.,]/g, ''));
  if (minVnd > maxVnd || minVnd < 1 || maxVnd > 100_000_000) return undefined;
  const evidence = db.prepare(`SELECT source_url FROM field_evidence WHERE store_id = ?
    AND field_name = 'price_range' AND field_value = ? ORDER BY confidence_level DESC LIMIT 1`).get(storeId, value) as Source | undefined;
  return publicUrl(evidence?.source_url) ? { minVnd, maxVnd, source: evidence.source_url } : undefined;
}

export function buildScoutDraft(db: ScoutDatabase, storeId: string, locationId?: string) {
  const store = db.prepare('SELECT * FROM stores WHERE id = ? AND merged_into_store_id IS NULL').get(storeId) as
    { name: string; description?: string; website?: string; city?: string; primary_category?: string;
      verification_status: string; price_range?: string; opening_hours_raw?: string } | undefined;
  if (!store || store.verification_status === 'rejected' || store.verification_status === 'duplicate') return null;
  const locations = db.prepare(
    'SELECT * FROM store_locations WHERE store_id = ? AND latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY confidence_level DESC, collected_at, location_id'
  ).all(storeId) as Location[];
  const location = locationId ? locations.find((item) => item.location_id === locationId) : locations[0];
  if (!location || !publicUrl(location.source_url) || !location.address.trim() ||
      !['exact_storefront', 'approximate_area'].includes(location.coordinate_precision)) return null;
  const city = explicitCity(location.address) || location.city || store.city;
  if (!city || !/\b(ho chi minh|sai gon|hcmc|tp\s*hcm)\b/.test(searchText(city))) return null;
  const sources = db.prepare('SELECT source_url FROM store_sources WHERE store_id = ? ORDER BY reliability_score DESC').all(storeId) as Source[];
  const socials = (db.prepare(
    'SELECT platform, url, source_url, handle FROM store_social_links WHERE store_id = ? ORDER BY confidence_level DESC'
  ).all(storeId) as { platform: string; url: string; source_url: string; handle: string | null }[])
    .filter((row) => publicUrl(row.url) && publicUrl(row.source_url)).slice(0, 20);
  const phones = db.prepare(
    "SELECT normalized_value, source_url FROM store_contact_methods WHERE store_id = ? AND contact_type IN ('store_phone','customer_support','sales_hotline') ORDER BY confidence_level DESC, source_url = ? DESC"
  ).all(storeId, location.source_url) as { normalized_value: string; source_url: string | null }[];
  const phone = phones.find((item) => /^\+\d{8,15}$/.test(item.normalized_value) && publicUrl(item.source_url));
  if (!phone && !socials.length) return null;

  const locationKey = createHash('sha256').update(addressKey(location.address)).digest('hex').slice(0, 16);
  const instagramHandle = socials.find((row) => row.platform === 'instagram' && /^[\w.]{1,60}$/.test(row.handle || ''))?.handle;
  const branch = location.branch_name && !/^(website location|headquarters)$/i.test(location.branch_name) ? location.branch_name : null;
  const name = searchText(store.name);
  const description = isStoreDescription(store.description) && name.length >= 3 && searchText(store.description).includes(name)
    ? store.description.slice(0, 4000)
    : undefined;
  return {
    scoutId: storeId + ':' + locationKey, name: (branch || store.name).slice(0, 120),
    description,
    categorySlug: mapToLocalfitCategory(store.primary_category).categorySlug,
    location: {
      address: location.address, lat: location.latitude, lng: location.longitude,
      district: location.district || undefined, source: location.source_url, precision: location.coordinate_precision, city: 'Ho Chi Minh City',
    },
    website: publicUrl(store.website) ? store.website : undefined,
    price: sourcedPrice(db, storeId, store.price_range),
    openingHoursRaw: (location.opening_hours || store.opening_hours_raw)?.slice(0, 400),
    phone: phone?.normalized_value, phoneSource: phone?.source_url, instagramHandle: instagramHandle || undefined,
    socials: socials.map((row) => ({ platform: row.platform, url: row.url, source: row.source_url })),
    sources: Array.from(new Set([location.source_url, location.maps_url, ...sources.map((row) => row.source_url)]
      .filter(publicUrl))).slice(0, 20),
  };
}
