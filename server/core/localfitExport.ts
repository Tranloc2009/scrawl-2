import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { z } from 'zod';
import type { ScoutDatabase } from '../db/database';
import { FASHION_CATEGORY_RULES } from './classifier';
import { resolveConfinedPath } from '../security/ssrf';

/**
 * Exact Localfit Shop Model verified read-only against:
 * https://github.com/Tranloc2009/fashion-map (src/types/domain.ts & supabase/migrations/202611280001_initial_schema.sql)
 */
export const LOCALFIT_CATEGORY_SLUGS = [
  'vintage',
  'thrift',
  'secondhand',
  'streetwear',
  'local-brand',
  'avant-garde',
] as const;

export type LocalfitCategorySlug = (typeof LOCALFIT_CATEGORY_SLUGS)[number];
export type LocalfitPriceTier = 'budget' | 'mid' | 'premium' | 'luxury';

export const localfitOpeningHourSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  dayLabel: z.string().min(2),
  openTime: z.string(),
  closeTime: z.string(),
  isClosed: z.boolean(),
});

export const localfitShopPhotoSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  alt: z.string().min(1),
  caption: z.string().optional(),
  isPrimary: z.boolean(),
});

export const localfitShopSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(2),
  name: z.string().min(2).max(120),
  tagline: z.string(),
  description: z.string(),
  categorySlug: z.enum(LOCALFIT_CATEGORY_SLUGS),
  categoryName: z.string().min(2),
  styleSlugs: z.array(z.string()),
  areaSlug: z.string().min(2),
  district: z.string().min(2),
  city: z.string().min(2),
  address: z.string().min(6).max(240),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  priceTier: z.enum(['budget', 'mid', 'premium', 'luxury']),
  priceMinVnd: z.number().int().min(0),
  priceMaxVnd: z.number().int().min(0),
  instagramHandle: z.string().optional(),
  websiteUrl: z.string().url().optional(),
  phone: z.string().optional(),
  isVerified: z.boolean(),
  isClaimed: z.boolean(),
  status: z.enum(['published', 'draft', 'archived']),
  ratingAvg: z.number().min(0).max(5),
  reviewCount: z.number().int().min(0),
  checkinCount: z.number().int().min(0),
  saveCount: z.number().int().min(0),
  photos: z.array(localfitShopPhotoSchema),
  openingHours: z.array(localfitOpeningHourSchema),
  priceObservations: z.array(
    z.object({
      id: z.string(),
      itemType: z.string(),
      minVnd: z.number().int().min(0),
      maxVnd: z.number().int().min(0),
      observedAt: z.string(),
      source: z.enum(['contributor', 'community', 'owner']),
    })
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type LocalfitShopRecord = z.infer<typeof localfitShopSchema>;

export interface LocalfitImageExportRecord {
  imageId: string;
  shopId: string;
  shopSlug: string;
  exportFileName: string;
  originalUrl: string;
  sourcePageUrl: string;
  imageType: string;
  width: number;
  height: number;
  sha256: string;
  perceptualHash: string;
  altText: string;
  attribution: string | null;
  rightsStatus: string;
  isPrimary: boolean;
}

export interface LocalfitExtendedMetadataRecord {
  scoutStoreId: string;
  shopSlug: string;
  country: string | null;
  province: string | null;
  ward: string | null;
  coordinatePrecision: string;
  googleMapsUrl: string | null;
  osmUrl: string | null;
  hasPhysicalStore: boolean;
  isOnlineOnly: boolean;
  onlineShoppingAvailable: boolean;
  deliveryInfo: string | null;
  branches: Array<Record<string, unknown>>;
  socialAccounts: Array<Record<string, unknown>>;
  contactMethods: Array<Record<string, unknown>>;
  shoppingChannels: Array<Record<string, unknown>>;
  sources: Array<Record<string, unknown>>;
  classificationEvidence: unknown[];
  scores: {
    dataQualityScore: number;
    discoveryScore: number;
    verificationConfidence: number;
    completenessOverall: number;
  };
}

export interface ExportValidationIssue {
  storeId: string;
  storeName: string;
  severity: 'error' | 'warning';
  field: string;
  message: string;
}

export interface LocalfitExportBundle {
  valid: boolean;
  dryRun: boolean;
  stores: LocalfitShopRecord[];
  images: LocalfitImageExportRecord[];
  extendedMetadata: LocalfitExtendedMetadataRecord[];
  manifest: {
    exportedAt: string;
    adapterVersion: string;
    targetRepository: string;
    targetModel: string;
    storeCount: number;
    imageCount: number;
    dryRun: boolean;
    schemaExtensionProposal: string[];
  };
  issues: ExportValidationIssue[];
}

const LOCALFIT_CATEGORY_NAMES: Record<LocalfitCategorySlug, string> = {
  vintage: 'Vintage',
  thrift: 'Thrift',
  secondhand: 'Secondhand',
  streetwear: 'Streetwear',
  'local-brand': 'Local Brand',
  'avant-garde': 'Avant-Garde',
};

export function mapToLocalfitCategory(scoutCategorySlug?: string | null): {
  categorySlug: LocalfitCategorySlug;
  categoryName: string;
} {
  if (scoutCategorySlug) {
    if ((LOCALFIT_CATEGORY_SLUGS as readonly string[]).includes(scoutCategorySlug)) {
      const slug = scoutCategorySlug as LocalfitCategorySlug;
      return { categorySlug: slug, categoryName: LOCALFIT_CATEGORY_NAMES[slug] };
    }
    const rule = FASHION_CATEGORY_RULES.find((r) => r.slug === scoutCategorySlug);
    if (rule) {
      return {
        categorySlug: rule.localfitSlug,
        categoryName: LOCALFIT_CATEGORY_NAMES[rule.localfitSlug],
      };
    }
  }
  return { categorySlug: 'local-brand', categoryName: 'Local Brand' };
}

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'store';
}

function inferPriceDefaults(priceTier?: string | null): { tier: LocalfitPriceTier; minVnd: number; maxVnd: number } {
  switch (priceTier) {
    case 'budget':
      return { tier: 'budget', minVnd: 100_000, maxVnd: 450_000 };
    case 'premium':
      return { tier: 'premium', minVnd: 600_000, maxVnd: 3_000_000 };
    case 'luxury':
      return { tier: 'luxury', minVnd: 2_000_000, maxVnd: 12_000_000 };
    default:
      return { tier: 'mid', minVnd: 250_000, maxVnd: 1_500_000 };
  }
}

export function buildLocalfitExportBundle(
  db: ScoutDatabase,
  options: {
    storeIds?: string[];
    campaignId?: string;
    approvedOnly?: boolean;
    dryRun?: boolean;
  }
): LocalfitExportBundle {
  const approvedOnly = options.approvedOnly !== false;
  const conditions: string[] = ['merged_into_store_id IS NULL'];
  const params: unknown[] = [];

  if (approvedOnly) {
    conditions.push("verification_status = 'verified'");
  }
  if (options.campaignId) {
    conditions.push('campaign_id = ?');
    params.push(options.campaignId);
  }
  if (options.storeIds && options.storeIds.length > 0) {
    const placeholders = options.storeIds.map(() => '?').join(', ');
    conditions.push(`id IN (${placeholders})`);
    params.push(...options.storeIds);
  }

  const rows = db
    .prepare(`SELECT * FROM stores WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC`)
    .all(...params) as Array<Record<string, unknown>>;

  const stores: LocalfitShopRecord[] = [];
  const images: LocalfitImageExportRecord[] = [];
  const extendedMetadata: LocalfitExtendedMetadataRecord[] = [];
  const issues: ExportValidationIssue[] = [];

  for (const row of rows) {
    const storeId = String(row.id);
    const storeName = String(row.name || '');

    if (row.verification_status !== 'verified') {
      issues.push({
        storeId,
        storeName,
        severity: 'error',
        field: 'verification_status',
        message: `Store status is "${row.verification_status}"; only verified/approved stores may be exported to Localfit.`,
      });
    }

    const socialRows = db
      .prepare('SELECT * FROM store_social_links WHERE store_id = ?')
      .all(storeId) as Array<Record<string, unknown>>;
    const contactRows = db
      .prepare('SELECT * FROM store_contact_methods WHERE store_id = ?')
      .all(storeId) as Array<Record<string, unknown>>;
    const locationRows = db
      .prepare('SELECT * FROM store_locations WHERE store_id = ?')
      .all(storeId) as Array<Record<string, unknown>>;
    const shoppingRows = db
      .prepare('SELECT * FROM store_shopping_channels WHERE store_id = ?')
      .all(storeId) as Array<Record<string, unknown>>;
    const sourceRows = db
      .prepare('SELECT id, source_type, source_name, source_url, reliability_score, collected_at FROM store_sources WHERE store_id = ?')
      .all(storeId) as Array<Record<string, unknown>>;
    const imageRows = db
      .prepare('SELECT * FROM store_images WHERE store_id = ? AND is_broken = 0 AND is_duplicate = 0 ORDER BY is_cover DESC, collected_at ASC')
      .all(storeId) as Array<Record<string, unknown>>;

    const ig = socialRows.find((s) => s.platform === 'instagram');
    const phone = contactRows.find((c) => ['store_phone', 'sales_hotline', 'customer_support'].includes(String(c.contact_type)));

    const { categorySlug, categoryName } = mapToLocalfitCategory(row.primary_category as string | null);
    const slug = String(row.slug || slugify(storeName));
    const district = String(row.district || row.city || 'Central');
    const city = String(row.city || '');
    const address = String(row.full_address || '');
    const lat = typeof row.latitude === 'number' ? row.latitude : NaN;
    const lng = typeof row.longitude === 'number' ? row.longitude : NaN;

    if (!address || address.length < 6) {
      issues.push({
        storeId,
        storeName,
        severity: 'error',
        field: 'address',
        message: 'Localfit Shop model requires a complete street address (>= 6 characters).',
      });
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      issues.push({
        storeId,
        storeName,
        severity: 'error',
        field: 'coordinates',
        message: 'Localfit Shop model requires valid latitude and longitude (PostGIS POINT 4326).',
      });
    }

    const eligibleImages = imageRows.filter((img) => img.rights_status !== 'restricted');
    if (eligibleImages.length === 0) {
      issues.push({
        storeId,
        storeName,
        severity: 'warning',
        field: 'photos',
        message: 'No eligible images available; store will export with an empty photos array.',
      });
    }

    const photos: LocalfitShopRecord['photos'] = eligibleImages.map((img, idx) => {
      const exportFileName = `images/${slug}_${String(img.image_id)}.webp`;
      images.push({
        imageId: String(img.image_id),
        shopId: storeId,
        shopSlug: slug,
        exportFileName,
        originalUrl: String(img.original_url),
        sourcePageUrl: String(img.source_page_url),
        imageType: String(img.image_type),
        width: Number(img.width || 0),
        height: Number(img.height || 0),
        sha256: String(img.sha256),
        perceptualHash: String(img.perceptual_hash),
        altText: String(img.alt_text || `${storeName} fashion store`),
        attribution: (img.attribution as string | null) || null,
        rightsStatus: String(img.rights_status),
        isPrimary: Boolean(img.is_cover) || idx === 0,
      });
      return {
        id: String(img.image_id),
        url: exportFileName,
        alt: String(img.alt_text || `${storeName} fashion store`),
        isPrimary: Boolean(img.is_cover) || idx === 0,
      };
    });

    const priceDefaults = inferPriceDefaults(row.price_tier as string | null);
    let styleSlugs: string[] = [];
    try {
      styleSlugs = JSON.parse(String(row.style_tags_json || '[]'));
    } catch {
      styleSlugs = [];
    }

    let openingHours: LocalfitShopRecord['openingHours'] = [];
    try {
      const parsedHours = JSON.parse(String(row.opening_hours_json || '[]'));
      if (Array.isArray(parsedHours)) openingHours = parsedHours;
    } catch {
      openingHours = [];
    }

    const candidateShop: LocalfitShopRecord = {
      id: storeId,
      slug,
      name: storeName,
      tagline: String(row.tagline || (row.description ? String(row.description).slice(0, 140) : `${categoryName} store in ${city || 'city'}`)),
      description: String(row.description || ''),
      categorySlug,
      categoryName,
      styleSlugs,
      areaSlug: slugify(district),
      district,
      city,
      address,
      lat: Number.isFinite(lat) ? lat : 0,
      lng: Number.isFinite(lng) ? lng : 0,
      priceTier: priceDefaults.tier,
      priceMinVnd: priceDefaults.minVnd,
      priceMaxVnd: priceDefaults.maxVnd,
      instagramHandle: ig?.handle ? String(ig.handle) : undefined,
      websiteUrl: row.website ? String(row.website) : undefined,
      phone: phone?.normalized_value ? String(phone.normalized_value) : undefined,
      isVerified: row.verification_status === 'verified',
      isClaimed: false,
      status: 'draft',
      ratingAvg: 0,
      reviewCount: 0,
      checkinCount: 0,
      saveCount: 0,
      photos,
      openingHours,
      priceObservations: [],
      createdAt: String(row.discovered_at || new Date().toISOString()),
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };

    const parsed = localfitShopSchema.safeParse(candidateShop);
    if (!parsed.success) {
      for (const err of parsed.error.issues) {
        issues.push({
          storeId,
          storeName,
          severity: 'error',
          field: err.path.join('.') || 'shop',
          message: err.message,
        });
      }
    } else if (Number.isFinite(lat) && Number.isFinite(lng)) {
      stores.push(parsed.data);
    }

    let classificationEvidence: unknown[] = [];
    try {
      classificationEvidence = JSON.parse(String(row.classification_evidence_json || '[]'));
    } catch {
      classificationEvidence = [];
    }

    // Preserve ALL fields not natively in Localfit's Shop model so nothing is ever silently discarded
    extendedMetadata.push({
      scoutStoreId: storeId,
      shopSlug: slug,
      country: (row.country as string | null) || null,
      province: (row.province as string | null) || null,
      ward: (row.ward as string | null) || null,
      coordinatePrecision: String(row.coordinate_precision || 'none'),
      googleMapsUrl: (row.google_maps_url as string | null) || null,
      osmUrl: (row.osm_url as string | null) || null,
      hasPhysicalStore: Boolean(row.has_physical_store),
      isOnlineOnly: Boolean(row.is_online_only),
      onlineShoppingAvailable: Boolean(row.online_shopping_available),
      deliveryInfo: (row.delivery_info as string | null) || null,
      branches: locationRows,
      socialAccounts: socialRows,
      contactMethods: contactRows,
      shoppingChannels: shoppingRows,
      sources: sourceRows,
      classificationEvidence,
      scores: {
        dataQualityScore: Number(row.data_quality_score || 0),
        discoveryScore: Number(row.discovery_score || 0),
        verificationConfidence: Number(row.verification_confidence || 0),
        completenessOverall: Number(row.completeness_overall || 0),
      },
    });
  }

  const hasBlockingErrors = issues.some((i) => i.severity === 'error');

  return {
    valid: !hasBlockingErrors && stores.length > 0,
    dryRun: Boolean(options.dryRun),
    stores,
    images,
    extendedMetadata,
    manifest: {
      exportedAt: new Date().toISOString(),
      adapterVersion: '1.0.0',
      targetRepository: 'https://github.com/Tranloc2009/fashion-map',
      targetModel: 'Localfit Shop (src/types/domain.ts + public.shops PostGIS)',
      storeCount: stores.length,
      imageCount: images.length,
      dryRun: Boolean(options.dryRun),
      schemaExtensionProposal: [
        'Add optional shop_social_links table (Facebook, TikTok, Zalo, WhatsApp, YouTube, Pinterest, Threads)',
        'Add optional shop_shopping_channels table (Shopee, Lazada, TikTok Shop, official online store URL)',
        'Add optional shop_branches table for multi-branch independent brands',
        'Add image rights_status, sha256, perceptual_hash, and attribution columns to shop_photos',
      ],
    },
    issues,
  };
}

export function exportBundleToCsv(bundle: LocalfitExportBundle): string {
  const headers = [
    'id',
    'slug',
    'name',
    'categorySlug',
    'categoryName',
    'district',
    'city',
    'address',
    'lat',
    'lng',
    'priceTier',
    'websiteUrl',
    'instagramHandle',
    'phone',
    'photoCount',
    'isVerified',
    'status',
  ];

  const escapeCsv = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const lines = [headers.join(',')];
  for (const s of bundle.stores) {
    lines.push(
      [
        s.id,
        s.slug,
        s.name,
        s.categorySlug,
        s.categoryName,
        s.district,
        s.city,
        s.address,
        s.lat,
        s.lng,
        s.priceTier,
        s.websiteUrl || '',
        s.instagramHandle || '',
        s.phone || '',
        s.photos.length,
        s.isVerified,
        s.status,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  return lines.join('\n');
}

export async function exportBundleToZipBuffer(
  db: ScoutDatabase,
  imageDir: string,
  bundle: LocalfitExportBundle
): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('localfit-stores.json', JSON.stringify(bundle.stores, null, 2));
  zip.file('localfit-images.json', JSON.stringify(bundle.images, null, 2));
  zip.file('localfit-extended-metadata.json', JSON.stringify(bundle.extendedMetadata, null, 2));
  zip.file('export-manifest.json', JSON.stringify(bundle.manifest, null, 2));
  zip.file('localfit-stores.csv', exportBundleToCsv(bundle));

  const imgFolder = zip.folder('images');
  for (const img of bundle.images) {
    const row = db
      .prepare('SELECT local_storage_path FROM store_images WHERE image_id = ?')
      .get(img.imageId) as { local_storage_path: string } | undefined;
    if (!row) continue;
    try {
      const fullPath = resolveConfinedPath(imageDir, row.local_storage_path);
      if (fs.existsSync(fullPath)) {
        const fileName = path.basename(img.exportFileName);
        imgFolder?.file(fileName, fs.readFileSync(fullPath));
      }
    } catch {
      // Skip missing/unsafe paths
    }
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
