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
  source_url: string | null;
  maps_url: string | null;
};
type Source = { source_url: string | null };

function publicUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; }
}

export function buildScoutDraft(db: ScoutDatabase, storeId: string, locationId?: string) {
  const store = db.prepare('SELECT * FROM stores WHERE id = ? AND merged_into_store_id IS NULL').get(storeId) as
    { name: string; description?: string; website?: string; city?: string; primary_category?: string; verification_status: string } | undefined;
  if (!store || store.verification_status === 'rejected' || store.verification_status === 'duplicate') return null;
  const locations = db.prepare(
    'SELECT * FROM store_locations WHERE store_id = ? AND latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY confidence_level DESC, collected_at, location_id'
  ).all(storeId) as Location[];
  const location = locationId ? locations.find((item) => item.location_id === locationId) : locations[0];
  if (!location || !publicUrl(location.source_url) || !location.address.trim()) return null;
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
    phone: phone?.normalized_value, phoneSource: phone?.source_url, instagramHandle: instagramHandle || undefined,
    socials: socials.map((row) => ({ platform: row.platform, url: row.url, source: row.source_url })),
    sources: Array.from(new Set([location.source_url, location.maps_url, ...sources.map((row) => row.source_url)]
      .filter(publicUrl))).slice(0, 20),
  };
}
