import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { z } from 'zod';
import type { ScoutConfig } from '../config';
import {
  createDatabaseBackup,
  listDatabaseBackups,
  logAudit,
  logSystem,
  verifyBackupIntegrity,
  type ScoutDatabase,
} from '../db/database';
import {
  claimFirstAdmin,
  createAuthMiddleware,
  isSetupRequired,
  loginAdmin,
  resolveSessionUser,
  revokeSession,
  type AuthenticatedRequest,
} from '../security/auth';
import { assertSafeExternalUrl, resolveConfinedPath } from '../security/ssrf';
import { mergeDuplicateStores, normalizeStoreName, extractDomain } from '../core/dedup';
import { getDirectorySizeBytes } from '../core/imagePipeline';
import {
  buildLocalfitExportBundle,
  exportBundleToCsv,
  exportBundleToZipBuffer,
} from '../core/localfitExport';
import { FASHION_CATEGORY_RULES } from '../core/classifier';
import { getRegisteredSourceAdapters } from '../crawler/sources';
import type { ScoutWorkerEngine } from '../crawler/worker';
import { buildScoutDraft } from '../core/localfitDraft';
import { getLocalfitDestination, pushLocalfitDraft, readDraftPhotos } from '../core/localfitPush';
import { searchText } from '../core/branchDiscovery';

const claimSchema = z.object({
  email: z.string().trim().email(),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

const createCampaignSchema = z.object({
  name: z.string().trim().min(2).max(120),
  country: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  neighborhoods: z.array(z.string().trim()).optional().default([]),
  keywords: z.array(z.string().trim()).optional().default([]),
  categories: z.array(z.string().trim()).optional().default([]),
  seedUrls: z.array(z.string().trim()).optional().default([]),
  maxPages: z.number().int().min(1).max(10).optional().default(10),
  crawlDepth: z.number().int().min(1).max(3).optional().default(3),
  maxRequests: z.number().int().min(3).max(100).optional().default(25),
  scheduleIntervalMinutes: z.number().int().min(15).max(43200).optional().default(1440),
  enabled: z.boolean().optional().default(true),
  runImmediately: z.boolean().optional().default(true),
});

const updateStoreSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  description: z.string().max(4000).nullable().optional(),
  tagline: z.string().max(240).nullable().optional(),
  primaryCategory: z.string().nullable().optional(),
  styleTags: z.array(z.string()).optional(),
  brandsCarried: z.array(z.string()).optional(),
  services: z.array(z.string()).optional(),
  priceRange: z.string().max(80).nullable().optional(),
  priceTier: z.enum(['budget', 'mid', 'premium', 'luxury']).nullable().optional(),
  website: z.string().url().nullable().optional(),
  country: z.string().max(80).nullable().optional(),
  province: z.string().max(80).nullable().optional(),
  city: z.string().max(80).nullable().optional(),
  district: z.string().max(80).nullable().optional(),
  ward: z.string().max(80).nullable().optional(),
  fullAddress: z.string().max(300).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  coordinatePrecision: z.enum(['exact_storefront', 'approximate_area', 'none']).optional(),
  openingHoursRaw: z.string().max(400).nullable().optional(),
  deliveryInfo: z.string().max(400).nullable().optional(),
  onlineShoppingAvailable: z.boolean().optional(),
  isOnlineOnly: z.boolean().optional(),
  verificationStatus: z
    .enum(['pending', 'verified', 'rejected', 'needs_correction', 'duplicate', 'incomplete'])
    .optional(),
  verifyLocation: z.boolean().optional(),
  coverImageId: z.string().nullable().optional(),
});

export function createApiRouter(
  db: ScoutDatabase,
  config: ScoutConfig,
  worker: ScoutWorkerEngine
): express.Router {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(db);
  const requireAdminOrReviewer = createAuthMiddleware(db, ['admin', 'reviewer']);
  db.function('scout_search_text', { deterministic: true }, (value: unknown) => searchText(String(value ?? '')));

  // Health Check (public, minimal)
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'localfit-scout-engine',
      timestamp: new Date().toISOString(),
    });
  });

  // ---------------- AUTHENTICATION ----------------
  router.get('/auth/status', (req, res) => {
    const user = resolveSessionUser(db, req.headers.authorization);
    res.json({
      setupRequired: isSetupRequired(db, config),
      envOverrideActive: Boolean(config.adminPasscodeEnv),
      authenticated: Boolean(user),
      user,
    });
  });

  router.post('/auth/claim', (req, res) => {
    const parsed = claimSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup data' });
      return;
    }
    try {
      const result = claimFirstAdmin(db, config, parsed.data);
      logAudit(db, {
        actorId: result.user.id,
        actorEmail: result.user.email,
        action: 'claim_first_admin',
        entityType: 'admin_user',
        entityId: result.user.id,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to claim admin' });
    }
  });

  router.post('/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }
    const result = loginAdmin(db, config, parsed.data);
    if (!result) {
      res.status(401).json({ error: 'Email hoặc mật khẩu không đúng.' });
      return;
    }
    res.json(result);
  });

  router.post('/auth/logout', (req, res) => {
    revokeSession(db, req.headers.authorization);
    res.json({ ok: true });
  });

  // Protect all operational endpoints below
  router.use(requireAuth);

  // ---------------- REFERENCE TAXONOMY ----------------
  router.get('/taxonomy', (_req, res) => {
    res.json({
      categories: FASHION_CATEGORY_RULES.map((r) => ({
        slug: r.slug,
        name: r.name,
        localfitSlug: r.localfitSlug,
      })),
    });
  });

  // ---------------- 1. OVERVIEW ----------------
  router.get('/overview', (_req, res) => {
    const storeTotals = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) as verified,
          SUM(CASE WHEN verification_status IN ('pending', 'needs_correction', 'incomplete') THEN 1 ELSE 0 END) as pendingReview,
          SUM(CASE WHEN verification_status = 'rejected' THEN 1 ELSE 0 END) as rejected,
          SUM(CASE WHEN date(discovered_at) = date('now') THEN 1 ELSE 0 END) as discoveredToday,
          COUNT(DISTINCT CASE WHEN country IS NOT NULL AND country != '' THEN country END) as countriesCovered,
          COUNT(DISTINCT CASE WHEN city IS NOT NULL AND city != '' THEN city END) as citiesCovered
         FROM stores
         WHERE merged_into_store_id IS NULL`
      )
      .get() as Record<string, number>;

    const imageTotals = db
      .prepare(
        `SELECT
          COUNT(*) as totalImages,
          SUM(CASE WHEN is_broken = 0 AND is_duplicate = 0 THEN 1 ELSE 0 END) as validImages,
          SUM(CASE WHEN is_duplicate = 1 THEN 1 ELSE 0 END) as duplicateImages,
          SUM(CASE WHEN rights_status = 'permitted' THEN 1 ELSE 0 END) as permittedImages
         FROM store_images`
      )
      .get() as Record<string, number>;

    const jobTotals = db
      .prepare(
        `SELECT
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as successfulJobs,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failedJobs,
          SUM(CASE WHEN status IN ('queued', 'running') THEN 1 ELSE 0 END) as activeOrQueued
         FROM crawl_jobs`
      )
      .get() as Record<string, number>;

    const discoveryGrowth = db
      .prepare(
        `SELECT date(discovered_at) as day, COUNT(*) as count
         FROM stores
         WHERE merged_into_store_id IS NULL
         GROUP BY date(discovered_at)
         ORDER BY day ASC
         LIMIT 30`
      )
      .all();

    const storesByCountry = db
      .prepare(
        `SELECT COALESCE(NULLIF(country, ''), 'Unspecified') as country, COUNT(*) as count
         FROM stores
         WHERE merged_into_store_id IS NULL
         GROUP BY country
         ORDER BY count DESC
         LIMIT 10`
      )
      .all();

    const storesByCategory = db
      .prepare(
        `SELECT COALESCE(NULLIF(primary_category, ''), 'unclassified') as category, COUNT(*) as count
         FROM stores
         WHERE merged_into_store_id IS NULL
         GROUP BY primary_category
         ORDER BY count DESC
         LIMIT 10`
      )
      .all();

    const imageByType = db
      .prepare(
        `SELECT image_type as type, COUNT(*) as count
         FROM store_images
         WHERE is_broken = 0
         GROUP BY image_type
         ORDER BY count DESC`
      )
      .all();

    const mapPins = db
      .prepare(
        `SELECT id, name, primary_category, city, country, latitude, longitude, coordinate_precision, verification_status, discovery_score
         FROM stores
         WHERE merged_into_store_id IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL
         LIMIT 500`
      )
      .all();

    const totalCompletedAndFailed = (jobTotals.successfulJobs || 0) + (jobTotals.failedJobs || 0);
    const crawlSuccessRate =
      totalCompletedAndFailed > 0
        ? Math.round(((jobTotals.successfulJobs || 0) / totalCompletedAndFailed) * 100)
        : 0;

    const verificationRate =
      (storeTotals.total || 0) > 0
        ? Math.round(((storeTotals.verified || 0) / (storeTotals.total || 1)) * 100)
        : 0;

    res.json({
      kpis: {
        totalStores: storeTotals.total || 0,
        verifiedStores: storeTotals.verified || 0,
        pendingReview: storeTotals.pendingReview || 0,
        rejectedStores: storeTotals.rejected || 0,
        totalImages: imageTotals.totalImages || 0,
        successfulJobs: jobTotals.successfulJobs || 0,
        failedJobs: jobTotals.failedJobs || 0,
        discoveredToday: storeTotals.discoveredToday || 0,
        countriesCovered: storeTotals.countriesCovered || 0,
        citiesCovered: storeTotals.citiesCovered || 0,
      },
      rates: {
        crawlSuccessRate,
        verificationRate,
      },
      charts: {
        discoveryGrowth,
        storesByCountry,
        storesByCategory,
        imageByType,
        imageStats: {
          total: imageTotals.totalImages || 0,
          valid: imageTotals.validImages || 0,
          duplicates: imageTotals.duplicateImages || 0,
          permitted: imageTotals.permittedImages || 0,
        },
      },
      mapPins,
    });
  });

  // ---------------- 2. DISCOVERY CAMPAIGNS ----------------
  router.get('/campaigns', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*,
          (SELECT COUNT(*) FROM stores s WHERE s.campaign_id = c.id AND s.merged_into_store_id IS NULL AND s.verification_status IN ('pending', 'needs_correction', 'incomplete')) as awaiting_verification,
          (SELECT COUNT(*) FROM stores s WHERE s.campaign_id = c.id AND s.merged_into_store_id IS NULL AND s.verification_status = 'verified') as approved_count,
          (SELECT COUNT(*) FROM crawl_jobs j WHERE j.campaign_id = c.id AND j.status IN ('queued', 'running')) as active_jobs
         FROM discovery_campaigns c
         ORDER BY c.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      campaigns: rows.map((r) => ({
        ...r,
        neighborhoods: JSON.parse(String(r.neighborhoods_json || '[]')),
        keywords: JSON.parse(String(r.keywords_json || '[]')),
        categories: JSON.parse(String(r.categories_json || '[]')),
        seedUrls: JSON.parse(String(r.seed_urls_json || '[]')),
        enabled: Boolean(r.enabled),
      })),
    });
  });

  router.post('/campaigns', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    const parsed = createCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign payload' });
      return;
    }

    const d = parsed.data;
    const id = `cmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    db.prepare(
      `INSERT INTO discovery_campaigns (
        id, name, country, city, neighborhoods_json, keywords_json, categories_json, seed_urls_json,
        max_pages, crawl_depth, max_requests, schedule_interval_minutes, enabled, status,
        next_run_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', datetime('now', '+' || ? || ' minutes'))`
    ).run(
      id,
      d.name,
      d.country,
      d.city,
      JSON.stringify(d.neighborhoods),
      JSON.stringify(d.keywords),
      JSON.stringify(d.categories),
      JSON.stringify(d.seedUrls),
      d.maxPages,
      d.crawlDepth,
      d.maxRequests,
      d.scheduleIntervalMinutes,
      d.enabled ? 1 : 0,
      d.scheduleIntervalMinutes
    );

    let jobId: string | null = null;
    if (d.runImmediately && d.enabled) {
      jobId = worker.enqueueCampaignDiscovery(id);
    }

    logAudit(db, {
      actorId: req.authUser?.id,
      actorEmail: req.authUser?.email,
      action: 'create_campaign',
      entityType: 'campaign',
      entityId: id,
      details: { name: d.name, country: d.country, city: d.city },
    });

    res.status(201).json({ id, jobId });
  });

  router.patch('/campaigns/:id', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT id FROM discovery_campaigns WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (typeof body.enabled === 'boolean') {
      db.prepare("UPDATE discovery_campaigns SET enabled = ?, updated_at = datetime('now') WHERE id = ?").run(
        body.enabled ? 1 : 0,
        id
      );
    }
    if (typeof body.scheduleIntervalMinutes === 'number' && body.scheduleIntervalMinutes >= 15) {
      db.prepare("UPDATE discovery_campaigns SET schedule_interval_minutes = ?, updated_at = datetime('now') WHERE id = ?").run(
        Math.round(body.scheduleIntervalMinutes),
        id
      );
    }
    res.json({ ok: true });
  });

  router.post('/campaigns/:id/action', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const action = String(req.body?.action || '');
    const campaign = db.prepare('SELECT * FROM discovery_campaigns WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    let jobId: string | null = null;
    if (action === 'pause') {
      db.prepare("UPDATE discovery_campaigns SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(id);
    } else if (action === 'resume') {
      db.prepare("UPDATE discovery_campaigns SET status = 'running', enabled = 1, updated_at = datetime('now') WHERE id = ?").run(id);
      const pending = db
        .prepare("SELECT COUNT(*) as c FROM crawl_jobs WHERE campaign_id = ? AND status = 'queued'")
        .get(id) as { c: number };
      if (pending.c === 0) jobId = worker.enqueueCampaignDiscovery(id);
      else setImmediate(() => void worker.tickQueue());
    } else if (action === 'stop') {
      db.prepare("UPDATE discovery_campaigns SET status = 'stopped', updated_at = datetime('now') WHERE id = ?").run(id);
      db.prepare("UPDATE crawl_jobs SET status = 'cancelled', updated_at = datetime('now') WHERE campaign_id = ? AND status = 'queued'").run(id);
    } else if (action === 'restart' || action === 'run') {
      db.prepare("UPDATE crawl_jobs SET status = 'cancelled', updated_at = datetime('now') WHERE campaign_id = ? AND status = 'queued'").run(id);
      db.prepare("UPDATE discovery_campaigns SET status = 'running', enabled = 1, updated_at = datetime('now') WHERE id = ?").run(id);
      jobId = worker.enqueueCampaignDiscovery(id);
    } else {
      res.status(400).json({ error: 'Unsupported campaign action' });
      return;
    }

    logAudit(db, {
      actorId: req.authUser?.id,
      actorEmail: req.authUser?.email,
      action: `campaign_${action}`,
      entityType: 'campaign',
      entityId: id,
    });

    res.json({ ok: true, action, jobId });
  });

  router.delete('/campaigns/:id', requireAdminOrReviewer, (req, res) => {
    const info = db.prepare('DELETE FROM discovery_campaigns WHERE id = ?').run(req.params.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    res.json({ ok: true });
  });

  // ---------------- 3. DISCOVERY EXPLORER & 4. STORE DETAIL ----------------
  router.get('/stores', (req, res) => {
    const conditions: string[] = ['s.merged_into_store_id IS NULL'];
    const params: unknown[] = [];

    if (req.query.country) {
      conditions.push('LOWER(s.country) = LOWER(?)');
      params.push(String(req.query.country));
    }
    if (req.query.city) {
      conditions.push('LOWER(s.city) = LOWER(?)');
      params.push(String(req.query.city));
    }
    if (req.query.category) {
      conditions.push('(s.primary_category = ? OR EXISTS (SELECT 1 FROM store_categories sc WHERE sc.store_id = s.id AND sc.category_slug = ?))');
      params.push(String(req.query.category), String(req.query.category));
    }
    if (req.query.style) {
      conditions.push('s.style_tags_json LIKE ?');
      params.push(`%"${String(req.query.style)}"%`);
    }
    if (req.query.status) {
      conditions.push('s.verification_status = ?');
      params.push(String(req.query.status));
    }
    if (req.query.campaignId) {
      conditions.push('s.campaign_id = ?');
      params.push(String(req.query.campaignId));
    }
    if (req.query.dateFrom) {
      conditions.push('date(s.discovered_at) >= date(?)');
      params.push(String(req.query.dateFrom));
    }
    if (req.query.search) {
      const q = `%${searchText(String(req.query.search))}%`;
      conditions.push('(scout_search_text(s.name) LIKE ? OR scout_search_text(s.city) LIKE ? OR scout_search_text(s.full_address) LIKE ? OR scout_search_text(s.website_domain) LIKE ?)');
      params.push(q, q, q, q);
    }

    const rows = db
      .prepare(
        `SELECT s.*,
          (SELECT COUNT(*) FROM store_images i WHERE i.store_id = s.id AND i.is_broken = 0) as image_count,
          (SELECT thumbnail_path FROM store_images i WHERE i.image_id = s.cover_image_id LIMIT 1) as cover_thumbnail_path,
          (SELECT preview_path FROM store_images i WHERE i.image_id = s.cover_image_id LIMIT 1) as cover_preview_path,
          (SELECT COUNT(*) FROM store_social_links sl WHERE sl.store_id = s.id) as social_count
         FROM stores s
         WHERE ${conditions.join(' AND ')}
         ORDER BY s.discovered_at DESC
         LIMIT 250`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const storeIds = rows.map((r) => String(r.id));
    const socialsByStore = new Map<string, Array<{ platform: string; url: string; handle: string | null }>>();
    if (storeIds.length > 0) {
      const placeholders = storeIds.map(() => '?').join(', ');
      const socialRows = db
        .prepare(`SELECT store_id, platform, url, handle FROM store_social_links WHERE store_id IN (${placeholders})`)
        .all(...storeIds) as Array<{ store_id: string; platform: string; url: string; handle: string | null }>;
      for (const s of socialRows) {
        const list = socialsByStore.get(s.store_id) || [];
        list.push({ platform: s.platform, url: s.url, handle: s.handle });
        socialsByStore.set(s.store_id, list);
      }
    }

    // Also return distinct filter facet values
    const countries = (
      db.prepare("SELECT DISTINCT country FROM stores WHERE merged_into_store_id IS NULL AND country IS NOT NULL AND country != '' ORDER BY country").all() as Array<{ country: string }>
    ).map((r) => r.country);
    const cities = (
      db.prepare("SELECT DISTINCT city FROM stores WHERE merged_into_store_id IS NULL AND city IS NOT NULL AND city != '' ORDER BY city").all() as Array<{ city: string }>
    ).map((r) => r.city);

    res.json({
      stores: rows.map((r) => ({
        ...r,
        styleTags: JSON.parse(String(r.style_tags_json || '[]')),
        socialLinks: socialsByStore.get(String(r.id)) || [],
        coverUrl: r.cover_preview_path
          ? `/media/${r.cover_preview_path}`
          : r.cover_thumbnail_path
          ? `/media/${r.cover_thumbnail_path}`
          : null,
      })),
      facets: { countries, cities },
    });
  });

  router.post('/stores/crawl-url', requireAdminOrReviewer, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      url: z.string().trim().url(),
      name: z.string().trim().min(2).max(120).optional(),
      country: z.string().trim().max(80).optional(),
      city: z.string().trim().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid public website URL.' });
      return;
    }

    try {
      const safe = await assertSafeExternalUrl(parsed.data.url);
      const hostLabel = safe.hostname
        .replace(/^www\./i, '')
        .split('.')[0]
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());

      const { storeId } = worker.ingestCandidate({
        sourceType: 'seed_url',
        sourceName: 'Direct URL Crawl',
        sourceUrl: safe.toString(),
        reliabilityScore: 88,
        name: parsed.data.name || hostLabel,
        website: safe.toString(),
        country: parsed.data.country || null,
        city: parsed.data.city || null,
        coordinatePrecision: 'none',
      });

      const jobId = worker.enqueueStoreWebsiteCrawl(storeId, safe.toString());
      res.status(201).json({ storeId, jobId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Blocked or unreachable URL' });
    }
  });

  router.get('/stores/:id', (req, res) => {
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }

    const categories = db
      .prepare('SELECT * FROM store_categories WHERE store_id = ? ORDER BY confidence DESC')
      .all(req.params.id) as Array<Record<string, unknown>>;
    const locations = db
      .prepare('SELECT * FROM store_locations WHERE store_id = ? ORDER BY collected_at ASC')
      .all(req.params.id);
    const locationEvidence = db
      .prepare('SELECT * FROM location_evidence WHERE store_id = ? ORDER BY collected_at DESC')
      .all(req.params.id);
    const socialLinks = db
      .prepare('SELECT * FROM store_social_links WHERE store_id = ? ORDER BY platform ASC')
      .all(req.params.id);
    const contactMethods = db
      .prepare('SELECT * FROM store_contact_methods WHERE store_id = ? ORDER BY contact_type ASC')
      .all(req.params.id);
    const contactEvidence = db
      .prepare('SELECT * FROM contact_evidence WHERE store_id = ? ORDER BY collected_at DESC')
      .all(req.params.id);
    const shoppingChannels = db
      .prepare('SELECT * FROM store_shopping_channels WHERE store_id = ? ORDER BY channel_type ASC')
      .all(req.params.id);
    const images = (
      db
        .prepare('SELECT * FROM store_images WHERE store_id = ? ORDER BY is_cover DESC, collected_at ASC')
        .all(req.params.id) as Array<Record<string, unknown>>
    ).map((img) => ({
      ...img,
      url: `/media/${img.local_storage_path}`,
      previewUrl: `/media/${img.preview_path || img.local_storage_path}`,
      thumbnailUrl: `/media/${img.thumbnail_path || img.local_storage_path}`,
    }));
    const sources = db
      .prepare('SELECT * FROM store_sources WHERE store_id = ? ORDER BY collected_at DESC')
      .all(req.params.id);
    const fieldEvidence = db
      .prepare('SELECT * FROM field_evidence WHERE store_id = ? ORDER BY collected_at DESC LIMIT 50')
      .all(req.params.id);
    const latestValidation = db
      .prepare('SELECT * FROM validation_results WHERE store_id = ? ORDER BY validated_at DESC LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    const crawlJob = db.prepare(
      "SELECT status FROM crawl_jobs WHERE job_type = 'website_crawl' AND json_extract(payload_json, '$.storeId') = ? ORDER BY created_at DESC, rowid DESC LIMIT 1"
    ).get(req.params.id);

    res.json({
      store: {
        ...store,
        styleTags: JSON.parse(String(store.style_tags_json || '[]')),
        brandsCarried: JSON.parse(String(store.brands_carried_json || '[]')),
        services: JSON.parse(String(store.services_json || '[]')),
        characteristics: JSON.parse(String(store.characteristics_json || '[]')),
        classificationEvidence: JSON.parse(String(store.classification_evidence_json || '[]')),
      },
      categories: categories.map((c) => ({
        ...c,
        matchedKeywords: JSON.parse(String(c.matched_keywords_json || '[]')),
      })),
      locations,
      crawlJob: crawlJob || null,
      locationEvidence,
      socialLinks,
      contactMethods,
      contactEvidence,
      shoppingChannels,
      images,
      sources,
      fieldEvidence,
      validation: latestValidation
        ? {
            ...latestValidation,
            checks: JSON.parse(String(latestValidation.checks_json || '[]')),
          }
        : null,
    });
  });

  router.get('/localfit/status', requireAdminOrReviewer, async (_req, res) => {
    const connection = getLocalfitDestination();
    if (!connection) return res.json({ configured: false, connected: false });
    const statusUrl = new URL('/api/scout/status', connection.url);
    try {
      const response = await fetch(statusUrl, {
        redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { Authorization: 'Bearer ' + connection.key },
      });
      const status = response.ok ? await response.json() : null;
      return res.json({ configured: true, connected: status?.importAuthorized === true });
    } catch {
      return res.json({ configured: true, connected: false });
    }
  });

  async function sendStore(req: AuthenticatedRequest, storeId: string, locationId?: string) {
    const store = db.prepare('SELECT verification_status FROM stores WHERE id = ?').get(storeId) as
      { verification_status: string } | undefined;
    if (store?.verification_status !== 'verified') {
      return { ok: false as const, code: 409, error: 'Hãy duyệt cửa hàng trong Scout trước khi gửi.' };
    }
    const draft = buildScoutDraft(db, storeId, locationId);
    if (!draft) {
      return { ok: false as const, code: 422,
        error: 'Cần chi nhánh ở TP.HCM có địa chỉ, tọa độ và số điện thoại hoặc link mạng xã hội có nguồn.' };
    }
    const connection = getLocalfitDestination();
    if (!connection) {
      return { ok: false as const, code: 503, error: 'Hãy thiết lập địa chỉ và khóa gửi LOCALFIT.' };
    }
    try {
      const photos = await readDraftPhotos(db, config.imageDir, storeId);
      const result = await pushLocalfitDraft(connection, { ...draft, photos });
      if (!result.ok) return result;
      logAudit(db, { actorId: req.authUser?.id, actorEmail: req.authUser?.email,
        action: 'send_localfit_draft', entityType: 'store', entityId: storeId,
        details: { localfitId: result.id, scoutId: draft.scoutId, status: result.status } });
      return result;
    } catch {
      return { ok: false as const, code: 502, error: 'Gửi thất bại. Kiểm tra kết nối hoặc ảnh đã duyệt rồi thử lại.' };
    }
  }

  router.post('/stores/:id/localfit-draft', requireAdminOrReviewer, async (req: AuthenticatedRequest, res) => {
    const locationId = z.string().min(1).max(100).optional().safeParse(req.body?.locationId);
    if (!locationId.success) return res.status(400).json({ error: 'Chi nhánh không hợp lệ.' });
    const result = await sendStore(req, req.params.id, locationId.data);
    return result.ok ? res.json(result) : res.status(result.code).json({ error: result.error });
  });

  router.post('/localfit/batch', requireAdminOrReviewer, async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({ storeIds: z.array(z.string().min(1).max(100)).min(1).max(10) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Chọn từ 1 đến 10 cửa hàng đã duyệt.' });
    const results = [];
    for (const id of new Set(parsed.data.storeIds)) {
      results.push({ storeId: id, ...await sendStore(req, id) });
    }
    return res.json({ results });
  });

  router.patch('/stores/:id', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    const parsed = updateStoreSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload' });
      return;
    }

    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }

    const d = parsed.data;
    const nextLat = d.latitude !== undefined ? d.latitude : (store.latitude as number | null);
    const nextLng = d.longitude !== undefined ? d.longitude : (store.longitude as number | null);
    const nextAddress = d.fullAddress !== undefined ? d.fullAddress : (store.full_address as string | null);
    const nextGoogleMaps =
      typeof nextLat === 'number' && typeof nextLng === 'number'
        ? `https://www.google.com/maps/search/?api=1&query=${nextLat},${nextLng}`
        : nextAddress
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nextAddress)}`
        : (store.google_maps_url as string | null);

    db.prepare(
      `UPDATE stores SET
        name = COALESCE(?, name),
        normalized_name = COALESCE(?, normalized_name),
        description = ?,
        tagline = ?,
        primary_category = ?,
        style_tags_json = COALESCE(?, style_tags_json),
        brands_carried_json = COALESCE(?, brands_carried_json),
        services_json = COALESCE(?, services_json),
        price_range = ?,
        price_tier = ?,
        website = ?,
        website_domain = ?,
        country = ?,
        province = ?,
        city = ?,
        district = ?,
        ward = ?,
        full_address = ?,
        latitude = ?,
        longitude = ?,
        coordinate_precision = COALESCE(?, coordinate_precision),
        google_maps_url = ?,
        opening_hours_raw = ?,
        delivery_info = ?,
        online_shopping_available = COALESCE(?, online_shopping_available),
        is_online_only = COALESCE(?, is_online_only),
        verification_status = COALESCE(?, verification_status),
        last_verified_at = CASE WHEN ? = 'verified' THEN datetime('now') ELSE last_verified_at END,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.name ?? null,
      d.name ? normalizeStoreName(d.name) : null,
      d.description !== undefined ? d.description : store.description,
      d.tagline !== undefined ? d.tagline : store.tagline,
      d.primaryCategory !== undefined ? d.primaryCategory : store.primary_category,
      d.styleTags ? JSON.stringify(d.styleTags) : null,
      d.brandsCarried ? JSON.stringify(d.brandsCarried) : null,
      d.services ? JSON.stringify(d.services) : null,
      d.priceRange !== undefined ? d.priceRange : store.price_range,
      d.priceTier !== undefined ? d.priceTier : store.price_tier,
      d.website !== undefined ? d.website : store.website,
      d.website !== undefined ? extractDomain(d.website) : store.website_domain,
      d.country !== undefined ? d.country : store.country,
      d.province !== undefined ? d.province : store.province,
      d.city !== undefined ? d.city : store.city,
      d.district !== undefined ? d.district : store.district,
      d.ward !== undefined ? d.ward : store.ward,
      nextAddress,
      nextLat,
      nextLng,
      d.coordinatePrecision ?? null,
      nextGoogleMaps,
      d.openingHoursRaw !== undefined ? d.openingHoursRaw : store.opening_hours_raw,
      d.deliveryInfo !== undefined ? d.deliveryInfo : store.delivery_info,
      d.onlineShoppingAvailable !== undefined ? (d.onlineShoppingAvailable ? 1 : 0) : null,
      d.isOnlineOnly !== undefined ? (d.isOnlineOnly ? 1 : 0) : null,
      d.verificationStatus ?? null,
      d.verificationStatus ?? null,
      req.params.id
    );

    if (d.verifyLocation) {
      db.prepare(
        `UPDATE store_locations SET verification_status = 'verified', last_verified_at = datetime('now') WHERE store_id = ?`
      ).run(req.params.id);
    }

    if (d.coverImageId !== undefined) {
      db.prepare('UPDATE store_images SET is_cover = 0 WHERE store_id = ?').run(req.params.id);
      if (d.coverImageId) {
        db.prepare('UPDATE store_images SET is_cover = 1 WHERE image_id = ? AND store_id = ?').run(
          d.coverImageId,
          req.params.id
        );
      }
      db.prepare('UPDATE stores SET cover_image_id = ? WHERE id = ?').run(d.coverImageId, req.params.id);
    }

    worker.recomputeStoreIntelligence(req.params.id, {});

    logAudit(db, {
      actorId: req.authUser?.id,
      actorEmail: req.authUser?.email,
      action: 'update_store',
      entityType: 'store',
      entityId: req.params.id,
      details: { verificationStatus: d.verificationStatus, verifyLocation: d.verifyLocation },
    });

    res.json({ ok: true });
  });

  router.post('/stores/:id/recrawl', requireAdminOrReviewer, (req, res) => {
    const store = db.prepare('SELECT id, website, campaign_id FROM stores WHERE id = ?').get(req.params.id) as
      | { id: string; website: string | null; campaign_id: string | null }
      | undefined;
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }
    if (!store.website) {
      res.status(400).json({ error: 'Store has no website URL to crawl.' });
      return;
    }
    const jobId = worker.enqueueStoreWebsiteCrawl(store.id, store.website, store.campaign_id);
    res.json({ ok: true, jobId });
  });

  // ---------------- 5. IMAGE LIBRARY ----------------
  router.get('/images', (req, res) => {
    const conditions: string[] = ['1=1'];
    const params: unknown[] = [];

    if (req.query.storeId) {
      conditions.push('i.store_id = ?');
      params.push(String(req.query.storeId));
    }
    if (req.query.imageType) {
      conditions.push('i.image_type = ?');
      params.push(String(req.query.imageType));
    }
    if (req.query.rightsStatus) {
      conditions.push('i.rights_status = ?');
      params.push(String(req.query.rightsStatus));
    }
    if (req.query.duplicatesOnly === 'true') {
      conditions.push('i.is_duplicate = 1');
    }
    if (req.query.brokenOnly === 'true') {
      conditions.push('i.is_broken = 1');
    }

    const rows = db
      .prepare(
        `SELECT i.*, s.name as store_name, s.city as store_city
         FROM store_images i
         JOIN stores s ON s.id = i.store_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY i.collected_at DESC
         LIMIT 300`
      )
      .all(...params) as Array<Record<string, unknown>>;

    res.json({
      images: rows.map((img) => ({
        ...img,
        url: `/media/${img.local_storage_path}`,
        previewUrl: `/media/${img.preview_path || img.local_storage_path}`,
        thumbnailUrl: `/media/${img.thumbnail_path || img.local_storage_path}`,
      })),
    });
  });

  router.patch('/images/:imageId', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    const img = db.prepare('SELECT * FROM store_images WHERE image_id = ?').get(req.params.imageId) as
      | Record<string, unknown>
      | undefined;
    if (!img) {
      res.status(404).json({ error: 'Image not found' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (body.setCover === true) {
      if (Number(img.width || 0) < 300 || Number(img.height || 0) < 200) {
        res.status(400).json({ error: 'Image resolution is too small to use as a store cover.' });
        return;
      }
      db.prepare('UPDATE store_images SET is_cover = 0 WHERE store_id = ?').run(img.store_id);
      db.prepare('UPDATE store_images SET is_cover = 1 WHERE image_id = ?').run(req.params.imageId);
      db.prepare("UPDATE stores SET cover_image_id = ?, updated_at = datetime('now') WHERE id = ?").run(
        req.params.imageId,
        img.store_id
      );
    }

    if (
      typeof body.rightsStatus === 'string' &&
      ['permitted', 'internal_review_only', 'rights_unknown', 'restricted'].includes(body.rightsStatus)
    ) {
      db.prepare('UPDATE store_images SET rights_status = ? WHERE image_id = ?').run(
        body.rightsStatus,
        req.params.imageId
      );
    }

    if (
      typeof body.imageType === 'string' &&
      ['storefront', 'interior', 'product', 'collection', 'lifestyle', 'logo', 'cover'].includes(body.imageType)
    ) {
      db.prepare('UPDATE store_images SET image_type = ? WHERE image_id = ?').run(
        body.imageType,
        req.params.imageId
      );
    }

    worker.recomputeStoreIntelligence(String(img.store_id), {});
    res.json({ ok: true });
  });

  router.delete('/images/:imageId', requireAdminOrReviewer, (req, res) => {
    const img = db.prepare('SELECT * FROM store_images WHERE image_id = ?').get(req.params.imageId) as
      | Record<string, unknown>
      | undefined;
    if (!img) {
      res.status(404).json({ error: 'Image not found' });
      return;
    }

    for (const rel of [img.local_storage_path, img.thumbnail_path, img.preview_path]) {
      if (typeof rel === 'string' && rel) {
        try {
          const abs = resolveConfinedPath(config.imageDir, rel);
          if (fs.existsSync(abs)) fs.unlinkSync(abs);
        } catch {
          // Ignore file removal error
        }
      }
    }

    db.prepare('DELETE FROM store_images WHERE image_id = ?').run(req.params.imageId);
    if (img.is_cover) {
      const fallback = db
        .prepare("SELECT image_id FROM store_images WHERE store_id = ? AND is_broken = 0 AND image_type != 'logo' LIMIT 1")
        .get(img.store_id) as { image_id: string } | undefined;
      db.prepare('UPDATE stores SET cover_image_id = ? WHERE id = ?').run(fallback?.image_id || null, img.store_id);
      if (fallback) {
        db.prepare('UPDATE store_images SET is_cover = 1 WHERE image_id = ?').run(fallback.image_id);
      }
    }
    worker.recomputeStoreIntelligence(String(img.store_id), {});
    res.json({ ok: true });
  });

  // ---------------- 6. DATA VALIDATION & DUPLICATES ----------------
  router.get('/duplicates', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT dc.*,
          sa.name as store_a_name, sa.full_address as store_a_address, sa.website as store_a_website,
          sa.city as store_a_city, sa.verification_status as store_a_status, sa.completeness_overall as store_a_completeness,
          sb.name as store_b_name, sb.full_address as store_b_address, sb.website as store_b_website,
          sb.city as store_b_city, sb.verification_status as store_b_status, sb.completeness_overall as store_b_completeness
         FROM duplicate_candidates dc
         JOIN stores sa ON sa.id = dc.store_a_id
         JOIN stores sb ON sb.id = dc.store_b_id
         WHERE dc.status = 'pending'
         ORDER BY dc.similarity_score DESC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      duplicates: rows.map((r) => ({
        ...r,
        reasons: JSON.parse(String(r.reasons_json || '[]')),
      })),
    });
  });

  router.post('/duplicates/merge', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      primaryStoreId: z.string().min(1),
      duplicateStoreId: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Both primaryStoreId and duplicateStoreId are required.' });
      return;
    }
    try {
      mergeDuplicateStores(db, {
        primaryStoreId: parsed.data.primaryStoreId,
        duplicateStoreId: parsed.data.duplicateStoreId,
        actorId: req.authUser?.id,
        actorEmail: req.authUser?.email,
      });
      worker.recomputeStoreIntelligence(parsed.data.primaryStoreId, {});
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Merge failed' });
    }
  });

  router.post('/duplicates/:id/dismiss', requireAdminOrReviewer, (req: AuthenticatedRequest, res) => {
    db.prepare(
      `UPDATE duplicate_candidates SET status = 'dismissed', resolved_by = ?, resolved_at = datetime('now') WHERE id = ?`
    ).run(req.authUser?.email || 'admin', req.params.id);
    res.json({ ok: true });
  });

  // ---------------- 7. EXPORT CENTER ----------------
  router.post('/export/preview', (req, res) => {
    const body = (req.body || {}) as {
      storeIds?: string[];
      campaignId?: string;
      approvedOnly?: boolean;
    };
    const bundle = buildLocalfitExportBundle(db, {
      storeIds: Array.isArray(body.storeIds) && body.storeIds.length ? body.storeIds : undefined,
      campaignId: body.campaignId || undefined,
      approvedOnly: body.approvedOnly !== false,
      dryRun: true,
    });
    res.json(bundle);
  });

  router.post('/export/download', requireAdminOrReviewer, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      format: z.enum(['json', 'csv', 'zip']),
      storeIds: z.array(z.string()).optional(),
      campaignId: z.string().optional(),
      approvedOnly: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export parameters' });
      return;
    }

    const bundle = buildLocalfitExportBundle(db, {
      storeIds: parsed.data.storeIds?.length ? parsed.data.storeIds : undefined,
      campaignId: parsed.data.campaignId || undefined,
      approvedOnly: parsed.data.approvedOnly,
      dryRun: false,
    });

    if (!bundle.valid) {
      res.status(422).json({
        error: 'Export validation failed against Localfit Shop model. Resolve blocking issues first.',
        issues: bundle.issues,
      });
      return;
    }

    const expId = `exp_${crypto.randomUUID().slice(0, 10)}`;
    const scope = parsed.data.campaignId
      ? `campaign:${parsed.data.campaignId}`
      : parsed.data.storeIds?.length
      ? `selected:${parsed.data.storeIds.length}`
      : 'approved_all';

    db.prepare(
      `INSERT INTO export_jobs (id, export_format, scope, store_count, image_count, dry_run, validation_errors_json, created_by)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      expId,
      parsed.data.format,
      scope,
      bundle.stores.length,
      bundle.images.length,
      JSON.stringify(bundle.issues),
      req.authUser?.email || 'admin'
    );

    if (parsed.data.format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="localfit-stores-${expId}.json"`);
      res.send(JSON.stringify({ stores: bundle.stores, images: bundle.images, extendedMetadata: bundle.extendedMetadata, manifest: bundle.manifest }, null, 2));
      return;
    }

    if (parsed.data.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="localfit-stores-${expId}.csv"`);
      res.send(exportBundleToCsv(bundle));
      return;
    }

    const zipBuf = await exportBundleToZipBuffer(db, config.imageDir, bundle);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="localfit-export-${expId}.zip"`);
    res.send(zipBuf);
  });

  router.get('/export/history', (_req, res) => {
    const history = db
      .prepare('SELECT * FROM export_jobs ORDER BY created_at DESC LIMIT 30')
      .all();
    res.json({ history });
  });

  // ---------------- 8. SYSTEM MONITOR ----------------
  router.get('/system/monitor', (_req, res) => {
    const stats = worker.getStats();
    const dbSizeBytes = fs.existsSync(config.dbPath) ? fs.statSync(config.dbPath).size : 0;
    const storageBytes = getDirectorySizeBytes(config.imageDir);
    const queueLength = (
      db.prepare("SELECT COUNT(*) as c FROM crawl_jobs WHERE status = 'queued'").get() as { c: number }
    ).c;

    const recentJobs = db
      .prepare('SELECT * FROM crawl_jobs ORDER BY created_at DESC LIMIT 20')
      .all();

    const errorLogs = db
      .prepare("SELECT * FROM system_logs WHERE level IN ('warn', 'error') ORDER BY created_at DESC LIMIT 40")
      .all();

    const recentLogs = db
      .prepare('SELECT * FROM system_logs ORDER BY created_at DESC LIMIT 30')
      .all();

    const backups = listDatabaseBackups(config.backupDir);
    const lastBackupAt = stats.lastBackupAt || backups[0]?.createdAt || null;

    const adapters = getRegisteredSourceAdapters().map((a) => ({
      id: a.id,
      name: a.name,
      available: a.isAvailable(config),
    }));

    res.json({
      serverStatus: 'online',
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      workerStatus: stats.workerStatus,
      schedulerStatus: stats.schedulerStatus,
      databaseSizeBytes: dbSizeBytes,
      storageUsageBytes: storageBytes,
      queueLength,
      activeJobs: stats.activeJobs,
      requestsPerMinute: stats.requestsLastMinute,
      lastSuccessfulCrawlAt: stats.lastSuccessfulCrawlAt,
      lastBackupAt,
      adapters,
      recentJobs,
      errorLogs,
      recentLogs,
      backups,
    });
  });

  router.post('/system/backup', requireAdminOrReviewer, async (req: AuthenticatedRequest, res) => {
    try {
      const bkp = await createDatabaseBackup(db, config.backupDir);
      logSystem(db, 'info', 'backup', `Manual backup created: ${bkp.filename} (${bkp.sizeBytes} bytes)`);
      logAudit(db, {
        actorId: req.authUser?.id,
        actorEmail: req.authUser?.email,
        action: 'create_backup',
        entityType: 'database',
        entityId: bkp.filename,
      });
      res.status(201).json(bkp);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed' });
    }
  });

  router.post('/system/backup/verify', requireAdminOrReviewer, (req, res) => {
    const filename = String(req.body?.filename || '');
    if (!filename || !filename.endsWith('.db')) {
      res.status(400).json({ error: 'Valid backup filename required.' });
      return;
    }
    try {
      const result = verifyBackupIntegrity(config.backupDir, filename);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Integrity check failed' });
    }
  });

  return router;
}
