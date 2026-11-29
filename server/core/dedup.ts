import type { ScoutDatabase } from '../db/database';
import { logAudit } from '../db/database';

export interface StoreDuplicateProfile {
  id: string;
  name: string;
  normalizedName: string;
  websiteDomain: string | null;
  fullAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  phones: string[];
  socialUrls: string[];
}

export interface DuplicateMatchResult {
  similarityScore: number;
  reasons: string[];
}

export function normalizeStoreName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(store|shop|boutique|studio|official|fashion|clothing|vn|co|ltd|llc|inc)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeAddress(address?: string | null): string {
  if (!address) return '';
  return address
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(street|st|road|rd|avenue|ave|district|dist|ward|phuong|quan|duong|so)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractDomain(url?: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      bigramsA.set(bg, count - 1);
      intersection++;
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

export function evaluateDuplicatePair(
  a: StoreDuplicateProfile,
  b: StoreDuplicateProfile
): DuplicateMatchResult {
  let score = 0;
  const reasons: string[] = [];

  // 1. Exact website domain match
  if (a.websiteDomain && b.websiteDomain && a.websiteDomain === b.websiteDomain) {
    score += 48;
    reasons.push(`Matching website domain (${a.websiteDomain})`);
  }

  // 2. Shared normalized E.164 phone number
  const sharedPhones = a.phones.filter((p) => b.phones.includes(p));
  if (sharedPhones.length > 0) {
    score += 42;
    reasons.push(`Matching phone number (${sharedPhones[0]})`);
  }

  // 3. Shared social link
  const sharedSocials = a.socialUrls.filter((s) => b.socialUrls.includes(s));
  if (sharedSocials.length > 0) {
    score += 45;
    reasons.push(`Matching social profile (${sharedSocials[0]})`);
  }

  // 4. Normalized store name fuzzy similarity
  const nameSim = diceSimilarity(a.normalizedName, b.normalizedName);
  if (a.normalizedName && a.normalizedName === b.normalizedName) {
    score += 35;
    reasons.push('Exact normalized store name');
  } else if (nameSim >= 0.78) {
    score += Math.round(nameSim * 30);
    reasons.push(`High fuzzy name similarity (${Math.round(nameSim * 100)}%)`);
  }

  // 5. Normalized address similarity
  const addrA = normalizeAddress(a.fullAddress);
  const addrB = normalizeAddress(b.fullAddress);
  if (addrA && addrB) {
    const addrSim = diceSimilarity(addrA, addrB);
    if (addrSim >= 0.8) {
      score += 25;
      reasons.push(`Matching normalized address (${Math.round(addrSim * 100)}%)`);
    }
  }

  // 6. Geographic proximity (< 120m)
  if (
    typeof a.latitude === 'number' &&
    typeof a.longitude === 'number' &&
    typeof b.latitude === 'number' &&
    typeof b.longitude === 'number'
  ) {
    const dist = haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude);
    if (dist <= 60) {
      score += 25;
      reasons.push(`Geographic distance ${Math.round(dist)}m`);
    } else if (dist <= 150 && nameSim >= 0.55) {
      score += 15;
      reasons.push(`Nearby coordinates (${Math.round(dist)}m) with similar name`);
    }
  }

  return {
    similarityScore: Math.min(100, score),
    reasons,
  };
}

export function scanDuplicatesForStore(db: ScoutDatabase, storeId: string): number {
  const allStores = db
    .prepare(
      `SELECT id, name, normalized_name, website_domain, full_address, latitude, longitude
       FROM stores
       WHERE merged_into_store_id IS NULL`
    )
    .all() as Array<{
    id: string;
    name: string;
    normalized_name: string;
    website_domain: string | null;
    full_address: string | null;
    latitude: number | null;
    longitude: number | null;
  }>;

  const target = allStores.find((s) => s.id === storeId);
  if (!target) return 0;

  const loadContacts = (id: string) =>
    (
      db
        .prepare("SELECT normalized_value FROM store_contact_methods WHERE store_id = ? AND contact_type != 'business_email'")
        .all(id) as Array<{ normalized_value: string }>
    ).map((r) => r.normalized_value);

  const loadSocials = (id: string) =>
    (db.prepare('SELECT url FROM store_social_links WHERE store_id = ?').all(id) as Array<{ url: string }>).map(
      (r) => r.url.toLowerCase()
    );

  const targetProfile: StoreDuplicateProfile = {
    id: target.id,
    name: target.name,
    normalizedName: target.normalized_name,
    websiteDomain: target.website_domain,
    fullAddress: target.full_address,
    latitude: target.latitude,
    longitude: target.longitude,
    phones: loadContacts(target.id),
    socialUrls: loadSocials(target.id),
  };

  let created = 0;
  for (const other of allStores) {
    if (other.id === target.id) continue;
    const otherProfile: StoreDuplicateProfile = {
      id: other.id,
      name: other.name,
      normalizedName: other.normalized_name,
      websiteDomain: other.website_domain,
      fullAddress: other.full_address,
      latitude: other.latitude,
      longitude: other.longitude,
      phones: loadContacts(other.id),
      socialUrls: loadSocials(other.id),
    };

    const result = evaluateDuplicatePair(targetProfile, otherProfile);
    // Never auto-merge uncertain matches: queue as candidate for administrator comparison
    if (result.similarityScore >= 55 && result.reasons.length > 0) {
      const [storeA, storeB] = [target.id, other.id].sort();
      const candId = `dup_${storeA.slice(-6)}_${storeB.slice(-6)}`;
      const info = db
        .prepare(
          `INSERT INTO duplicate_candidates (id, store_a_id, store_b_id, similarity_score, reasons_json, status)
           VALUES (?, ?, ?, ?, ?, 'pending')
           ON CONFLICT(store_a_id, store_b_id) DO UPDATE SET
             similarity_score = excluded.similarity_score,
             reasons_json = excluded.reasons_json`
        )
        .run(candId, storeA, storeB, result.similarityScore, JSON.stringify(result.reasons));
      if (info.changes > 0) created++;
    }
  }
  return created;
}

export function mergeDuplicateStores(
  db: ScoutDatabase,
  params: {
    primaryStoreId: string;
    duplicateStoreId: string;
    actorId?: string | null;
    actorEmail?: string | null;
  }
): void {
  if (params.primaryStoreId === params.duplicateStoreId) {
    throw new Error('Cannot merge a store into itself');
  }

  const tx = db.transaction(() => {
    const primary = db.prepare('SELECT * FROM stores WHERE id = ?').get(params.primaryStoreId) as Record<string, unknown> | undefined;
    const dup = db.prepare('SELECT * FROM stores WHERE id = ?').get(params.duplicateStoreId) as Record<string, unknown> | undefined;
    if (!primary || !dup) throw new Error('Store not found for merge');

    // Fill missing scalar fields on primary without discarding existing verified fields
    const fill = (col: string) => primary[col] || dup[col] || null;
    db.prepare(
      `UPDATE stores SET
        description = ?,
        website = ?,
        website_domain = ?,
        full_address = ?,
        country = ?,
        province = ?,
        city = ?,
        district = ?,
        latitude = COALESCE(latitude, ?),
        longitude = COALESCE(longitude, ?),
        google_maps_url = COALESCE(google_maps_url, ?),
        osm_url = COALESCE(osm_url, ?),
        opening_hours_raw = COALESCE(opening_hours_raw, ?),
        price_range = COALESCE(price_range, ?),
        delivery_info = COALESCE(delivery_info, ?),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      fill('description'),
      fill('website'),
      fill('website_domain'),
      fill('full_address'),
      fill('country'),
      fill('province'),
      fill('city'),
      fill('district'),
      dup.latitude,
      dup.longitude,
      dup.google_maps_url,
      dup.osm_url,
      dup.opening_hours_raw,
      dup.price_range,
      dup.delivery_info,
      params.primaryStoreId
    );

    // Preserve all sources, evidence, locations, images, contacts, social links, shopping channels
    db.prepare('UPDATE OR IGNORE store_sources SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE field_evidence SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE store_locations SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE location_evidence SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE OR IGNORE store_social_links SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE OR IGNORE store_contact_methods SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE contact_evidence SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE OR IGNORE store_shopping_channels SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE OR IGNORE store_categories SET store_id = ? WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);
    db.prepare('UPDATE store_images SET store_id = ?, is_cover = 0 WHERE store_id = ?').run(params.primaryStoreId, params.duplicateStoreId);

    // Mark duplicate record as merged (preserve historical row)
    db.prepare(
      `UPDATE stores SET verification_status = 'duplicate', merged_into_store_id = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(params.primaryStoreId, params.duplicateStoreId);

    // Update duplicate candidate status
    db.prepare(
      `UPDATE duplicate_candidates SET status = 'merged', resolved_by = ?, resolved_at = datetime('now')
       WHERE (store_a_id = ? AND store_b_id = ?) OR (store_a_id = ? AND store_b_id = ?)`
    ).run(
      params.actorEmail || 'admin',
      params.primaryStoreId,
      params.duplicateStoreId,
      params.duplicateStoreId,
      params.primaryStoreId
    );

    logAudit(db, {
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      action: 'merge_duplicate_store',
      entityType: 'store',
      entityId: params.primaryStoreId,
      details: { mergedDuplicateId: params.duplicateStoreId },
    });
  });

  tx();
}
