import crypto from 'node:crypto';
import type { ScoutConfig } from '../config';
import {
  createDatabaseBackup,
  logSystem,
  type ScoutDatabase,
} from '../db/database';
import { classifyFashionStore, computeStoreScores } from '../core/classifier';
import { extractDomain, normalizeStoreName, scanDuplicatesForStore } from '../core/dedup';
import { normalizePhoneNumber, inferCountryCodeFromHint, type ExtractedImageCandidate } from '../core/extractors';
import { downloadAndCollectImages } from '../core/imagePipeline';
import { expandDiscoveryQueries } from '../core/keywordExpander';
import { addressKey, explicitCity, isStoreDescription } from '../core/branchDiscovery';
import { slugify } from '../core/localfitExport';
import { validateStoreRecord } from '../core/validation';
import {
  geocodeAddressNominatim,
  getRegisteredSourceAdapters,
  type DiscoveredStoreCandidate,
} from './sources';
import { crawlStoreWebsite } from './websiteCrawler';

export interface WorkerRuntimeStats {
  workerStatus: 'running' | 'idle' | 'stopped';
  schedulerStatus: 'running' | 'stopped';
  activeJobs: number;
  requestsLastMinute: number;
  lastSuccessfulCrawlAt: string | null;
  lastBackupAt: string | null;
  startedAt: string;
}

export class ScoutWorkerEngine {
  private db: ScoutDatabase;
  private config: ScoutConfig;
  private running = false;
  private activeJobs = 0;
  private requestTimestamps: number[] = [];
  private workerTimer: NodeJS.Timeout | null = null;
  private schedulerTimer: NodeJS.Timeout | null = null;
  private lastSuccessfulCrawlAt: string | null = null;
  private lastBackupAt: string | null = null;
  private readonly startedAt = new Date().toISOString();

  constructor(db: ScoutDatabase, config: ScoutConfig) {
    this.db = db;
    this.config = config;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.recoverInterruptedJobs();

    // Poll persistent SQLite job queue every 2.5 seconds
    this.workerTimer = setInterval(() => {
      void this.tickQueue();
    }, 2500);

    // Check scheduled campaigns & automatic backups every 60 seconds
    this.schedulerTimer = setInterval(() => {
      void this.tickScheduler();
    }, 60_000);

    logSystem(this.db, 'info', 'worker', 'Scout worker and scheduler started');
  }

  stop(): void {
    this.running = false;
    if (this.workerTimer) clearInterval(this.workerTimer);
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    this.workerTimer = null;
    this.schedulerTimer = null;
    logSystem(this.db, 'info', 'worker', 'Scout worker stopped gracefully');
  }

  getStats(): WorkerRuntimeStats {
    const cutoff = Date.now() - 60_000;
    this.requestTimestamps = this.requestTimestamps.filter((t) => t >= cutoff);
    return {
      workerStatus: !this.running ? 'stopped' : this.activeJobs > 0 ? 'running' : 'idle',
      schedulerStatus: this.running ? 'running' : 'stopped',
      activeJobs: this.activeJobs,
      requestsLastMinute: this.requestTimestamps.length,
      lastSuccessfulCrawlAt: this.lastSuccessfulCrawlAt,
      lastBackupAt: this.lastBackupAt,
      startedAt: this.startedAt,
    };
  }

  private recordRequest(): void {
    this.requestTimestamps.push(Date.now());
  }

  /**
   * Restart recovery: safely requeue any jobs left in 'running' state after a crash/restart
   * without creating duplicate jobs.
   */
  recoverInterruptedJobs(): number {
    const res = this.db
      .prepare(
        `UPDATE crawl_jobs
         SET status = 'queued',
             error_message = COALESCE(error_message, 'Recovered safely after server restart'),
             updated_at = datetime('now')
         WHERE status = 'running'`
      )
      .run();
    if (res.changes > 0) {
      logSystem(this.db, 'warn', 'recovery', `Recovered ${res.changes} interrupted job(s) after restart`);
    }
    return res.changes;
  }

  enqueueCampaignDiscovery(campaignId: string): string {
    // Prevent duplicate queued/running discovery jobs for the same campaign
    const existing = this.db
      .prepare(
        `SELECT id FROM crawl_jobs
         WHERE campaign_id = ? AND job_type = 'discovery' AND status IN ('queued', 'running')
         LIMIT 1`
      )
      .get(campaignId) as { id: string } | undefined;

    if (existing) return existing.id;

    const jobId = `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO crawl_jobs (id, campaign_id, job_type, payload_json, status, max_attempts)
         VALUES (?, ?, 'discovery', ?, 'queued', 3)`
      )
      .run(jobId, campaignId, JSON.stringify({ campaignId }));

    this.db
      .prepare(
        `UPDATE discovery_campaigns SET status = 'running', updated_at = datetime('now') WHERE id = ?`
      )
      .run(campaignId);

    // Kick queue immediately for low-latency responsiveness
    setImmediate(() => {
      void this.tickQueue();
    });

    return jobId;
  }

  enqueueStoreWebsiteCrawl(storeId: string, url: string, campaignId?: string | null): string {
    const existing = this.db
      .prepare(
        `SELECT id FROM crawl_jobs
         WHERE job_type = 'website_crawl' AND target_url = ? AND status IN ('queued', 'running')
         LIMIT 1`
      )
      .get(url) as { id: string } | undefined;
    if (existing) return existing.id;

    const jobId = `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO crawl_jobs (id, campaign_id, job_type, target_url, payload_json, status, max_attempts)
         VALUES (?, ?, 'website_crawl', ?, ?, 'queued', 3)`
      )
      .run(jobId, campaignId || null, url, JSON.stringify({ storeId, url }));

    setImmediate(() => {
      void this.tickQueue();
    });
    return jobId;
  }

  async tickQueue(): Promise<void> {
    if (!this.running || this.activeJobs >= this.config.maxConcurrency) return;

    const job = this.db
      .prepare(
        `SELECT j.* FROM crawl_jobs j
         LEFT JOIN discovery_campaigns c ON c.id = j.campaign_id
         WHERE j.status = 'queued'
           AND (j.next_retry_at IS NULL OR j.next_retry_at <= datetime('now'))
           AND (j.campaign_id IS NULL OR c.status NOT IN ('paused', 'stopped'))
         ORDER BY j.created_at ASC
         LIMIT 1`
      )
      .get() as Record<string, unknown> | undefined;

    if (!job) return;

    const jobId = String(job.id);
    const claimed = this.db
      .prepare(
        `UPDATE crawl_jobs
         SET status = 'running', attempts = attempts + 1, started_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ? AND status = 'queued'`
      )
      .run(jobId);
    if (claimed.changes === 0) return;

    this.activeJobs++;
    try {
      const payload = JSON.parse(String(job.payload_json || '{}')) as Record<string, unknown>;
      if (job.job_type === 'discovery') {
        await this.executeDiscoveryJob(jobId, String(payload.campaignId || job.campaign_id));
      } else if (job.job_type === 'website_crawl') {
        await this.executeWebsiteCrawlJob(
          jobId,
          String(payload.storeId),
          String(payload.url || job.target_url),
          job.campaign_id ? String(job.campaign_id) : null
        );
      }

      this.db
        .prepare(
          `UPDATE crawl_jobs SET status = 'completed', finished_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
        )
        .run(jobId);
      this.lastSuccessfulCrawlAt = new Date().toISOString();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const attempts = Number(job.attempts || 0) + 1;
      const maxAttempts = Number(job.max_attempts || 3);

      if (attempts < maxAttempts) {
        const backoffSeconds = Math.pow(2, attempts) * 15;
        this.db
          .prepare(
            `UPDATE crawl_jobs
             SET status = 'queued', error_message = ?,
                 next_retry_at = datetime('now', '+' || ? || ' seconds'),
                 updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(errMsg, backoffSeconds, jobId);
      } else {
        this.db
          .prepare(
            `UPDATE crawl_jobs
             SET status = 'failed', error_message = ?, finished_at = datetime('now'), updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(errMsg, jobId);
        if (job.campaign_id) {
          this.db
            .prepare(
              `UPDATE discovery_campaigns SET failed_count = failed_count + 1, updated_at = datetime('now') WHERE id = ?`
            )
            .run(job.campaign_id);
        }
      }
      logSystem(this.db, 'error', 'worker', `Job ${jobId} failed: ${errMsg}`, { jobId, jobType: job.job_type });
    } finally {
      this.activeJobs--;
      // Check if more queued work exists
      if (this.running) {
        setTimeout(() => {
          void this.tickQueue();
        }, 300);
      }
    }
  }

  private async tickScheduler(): Promise<void> {
    if (!this.running) return;

    // 1. Trigger enabled campaigns whose next_run_at has passed
    const dueCampaigns = this.db
      .prepare(
        `SELECT id, schedule_interval_minutes FROM discovery_campaigns
         WHERE enabled = 1 AND status IN ('idle', 'completed')
           AND next_run_at IS NOT NULL AND next_run_at <= datetime('now')`
      )
      .all() as Array<{ id: string; schedule_interval_minutes: number }>;

    for (const c of dueCampaigns) {
      const runId = `sch_${crypto.randomUUID().slice(0, 10)}`;
      this.db
        .prepare("INSERT INTO scheduler_runs (id, task_name, status, details) VALUES (?, ?, 'completed', ?)")
        .run(runId, `campaign:${c.id}`, 'Enqueued scheduled discovery run');
      this.enqueueCampaignDiscovery(c.id);
    }

    // 2. Scheduled SQLite automatic backup
    const lastRun = this.db
      .prepare("SELECT finished_at FROM scheduler_runs WHERE task_name = 'auto_backup' AND status = 'completed' ORDER BY finished_at DESC LIMIT 1")
      .get() as { finished_at: string } | undefined;

    const hoursSinceBackup = lastRun
      ? (Date.now() - new Date(lastRun.finished_at).getTime()) / 3_600_000
      : Infinity;

    if (hoursSinceBackup >= this.config.backupIntervalHours) {
      const runId = `sch_bkp_${Date.now()}`;
      this.db
        .prepare("INSERT INTO scheduler_runs (id, task_name, status) VALUES (?, 'auto_backup', 'running')")
        .run(runId);
      try {
        const bkp = await createDatabaseBackup(this.db, this.config.backupDir);
        this.lastBackupAt = bkp.createdAt;
        this.db
          .prepare("UPDATE scheduler_runs SET status = 'completed', details = ?, finished_at = datetime('now') WHERE id = ?")
          .run(`Backup created: ${bkp.filename} (${bkp.sizeBytes} bytes)`, runId);
      } catch (err) {
        this.db
          .prepare("UPDATE scheduler_runs SET status = 'failed', details = ?, finished_at = datetime('now') WHERE id = ?")
          .run(err instanceof Error ? err.message : String(err), runId);
      }
    }
  }

  async executeDiscoveryJob(jobId: string, campaignId: string): Promise<void> {
    const campaign = this.db
      .prepare('SELECT * FROM discovery_campaigns WHERE id = ?')
      .get(campaignId) as Record<string, unknown> | undefined;
    if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

    const keywords = JSON.parse(String(campaign.keywords_json || '[]')) as string[];
    const categories = JSON.parse(String(campaign.categories_json || '[]')) as string[];
    const neighborhoods = JSON.parse(String(campaign.neighborhoods_json || '[]')) as string[];
    const seedUrls = JSON.parse(String(campaign.seed_urls_json || '[]')) as string[];
    const maxRequests = Math.min(80, Math.max(5, Number(campaign.max_requests || 25)));

    // Expand multilingual queries within crawl budget
    const expanded = expandDiscoveryQueries({
      country: String(campaign.country),
      city: String(campaign.city),
      neighborhoods,
      categories,
      customKeywords: keywords,
      maxBudget: Math.min(40, maxRequests),
    });

    const insertQuery = this.db.prepare(
      `INSERT INTO discovery_queries (id, campaign_id, query_text, category, language, source_adapter, status)
       VALUES (?, ?, ?, ?, ?, ?, 'completed')`
    );
    for (const q of expanded.slice(0, 15)) {
      insertQuery.run(
        `qry_${crypto.randomUUID().slice(0, 10)}`,
        campaignId,
        q.queryText,
        q.category,
        q.language,
        'keyword_expander'
      );
    }

    const adapters = getRegisteredSourceAdapters().filter((a) => a.isAvailable(this.config));
    const allCandidates: DiscoveredStoreCandidate[] = [];
    const past = this.db.prepare(`SELECT COUNT(*) AS total FROM crawl_jobs
      WHERE campaign_id = ? AND job_type = 'discovery' AND status IN ('completed', 'failed')`).get(campaignId) as { total: number };
    const neighborhood = neighborhoods.length ? neighborhoods[past.total % neighborhoods.length] : undefined;

    for (const adapter of adapters) {
      // Stop early if campaign was paused or stopped mid-flight
      const liveState = this.db
        .prepare('SELECT status FROM discovery_campaigns WHERE id = ?')
        .get(campaignId) as { status: string } | undefined;
      if (!liveState || liveState.status === 'paused' || liveState.status === 'stopped') {
        return;
      }

      this.recordRequest();
      try {
        const discovered = await adapter.discover({
          country: String(campaign.country),
          city: String(campaign.city),
          neighborhood,
          categories,
          keywords: expanded.map((e) => e.queryText),
          seedUrls,
          maxResults: Math.max(4, Math.min(18, maxRequests)),
          config: this.config,
        });
        allCandidates.push(...discovered);
        logSystem(
          this.db,
          'info',
          'discovery',
          `Adapter ${adapter.name} returned ${discovered.length} real candidate(s) for "${campaign.name}"`
        );
      } catch (err) {
        logSystem(
          this.db,
          'warn',
          'discovery',
          `Adapter ${adapter.name} error: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    let discoveredAdded = 0;
    let duplicatesFlagged = 0;

    for (const cand of allCandidates.slice(0, maxRequests)) {
      const { storeId, isNew, duplicateMatches } = this.ingestCandidate(cand, campaignId);
      if (isNew) discoveredAdded++;
      if (duplicateMatches > 0) duplicatesFlagged++;

      // Enqueue website crawler if store has a real website URL
      if (cand.website) {
        this.enqueueStoreWebsiteCrawl(storeId, cand.website, campaignId);
      }
    }

    const intervalMins = Math.max(15, Number(campaign.schedule_interval_minutes || 1440));
    this.db
      .prepare(
        `UPDATE discovery_campaigns
         SET discovered_count = discovered_count + ?,
             duplicate_count = duplicate_count + ?,
             status = CASE WHEN status = 'running' THEN 'completed' ELSE status END,
             last_run_at = datetime('now'),
             next_run_at = datetime('now', '+' || ? || ' minutes'),
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(discoveredAdded, duplicatesFlagged, intervalMins, campaignId);

    this.db
      .prepare(`UPDATE crawl_jobs SET checkpoint_json = ? WHERE id = ?`)
      .run(JSON.stringify({ candidatesProcessed: allCandidates.length, discoveredAdded }), jobId);
  }

  ingestCandidate(
    cand: DiscoveredStoreCandidate,
    campaignId?: string | null
  ): { storeId: string; isNew: boolean; duplicateMatches: number } {
    const normName = normalizeStoreName(cand.name);
    const domain = extractDomain(cand.website);

    // Check if exact source URL or exact domain already ingested
    const existingBySource = this.db
      .prepare('SELECT store_id FROM store_sources WHERE source_url = ? LIMIT 1')
      .get(cand.sourceUrl) as { store_id: string } | undefined;

    let storeId = existingBySource?.store_id;
    let isNew = false;

    if (!storeId && domain) {
      const existingByDomain = this.db
        .prepare('SELECT id FROM stores WHERE website_domain = ? AND merged_into_store_id IS NULL LIMIT 1')
        .get(domain) as { id: string } | undefined;
      if (existingByDomain) storeId = existingByDomain.id;
    }

    const googleMapsUrl =
      typeof cand.latitude === 'number' && typeof cand.longitude === 'number'
        ? `https://www.google.com/maps/search/?api=1&query=${cand.latitude},${cand.longitude}`
        : cand.fullAddress
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cand.fullAddress)}`
        : null;

    if (!storeId) {
      isNew = true;
      storeId = `str_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const slug = `${slugify(cand.name)}-${storeId.slice(-4)}`;
      this.db
        .prepare(
          `INSERT INTO stores (
            id, campaign_id, slug, name, normalized_name, website, website_domain,
            country, province, city, district, ward, full_address,
            latitude, longitude, coordinate_precision, google_maps_url, osm_url,
            opening_hours_raw, verification_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
        )
        .run(
          storeId,
          campaignId || null,
          slug,
          cand.name,
          normName,
          cand.website || null,
          domain,
          cand.country || null,
          cand.province || null,
          cand.city || null,
          cand.district || null,
          cand.ward || null,
          cand.fullAddress || null,
          cand.latitude ?? null,
          cand.longitude ?? null,
          cand.coordinatePrecision,
          googleMapsUrl,
          cand.osmUrl || null,
          cand.openingHoursRaw || null
        );
    }

    // Record source provenance
    this.db
      .prepare(
        `INSERT OR IGNORE INTO store_sources (id, store_id, source_type, source_name, source_url, external_id, reliability_score, raw_payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `src_${crypto.randomUUID().slice(0, 10)}`,
        storeId,
        cand.sourceType,
        cand.sourceName,
        cand.sourceUrl,
        cand.externalId || null,
        cand.reliabilityScore,
        cand.rawPayload ? JSON.stringify(cand.rawPayload) : null
      );

    // Record location & evidence when address or coordinates exist
    if (cand.fullAddress || (cand.latitude !== null && cand.latitude !== undefined)) {
      const existingLoc = this.db
        .prepare('SELECT location_id FROM store_locations WHERE store_id = ? AND source_url = ? LIMIT 1')
        .get(storeId, cand.sourceUrl) as { location_id: string } | undefined;

      if (!existingLoc) {
        const locId = `loc_${crypto.randomUUID().slice(0, 10)}`;
        this.db
          .prepare(
            `INSERT INTO store_locations (
              location_id, store_id, branch_name, address, country, province, city, district, ward,
              latitude, longitude, maps_url, osm_url, location_type, coordinate_precision,
              opening_hours, verification_status, confidence_level, source_url, last_checked_at
            ) VALUES (?, ?, 'Main Store', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'flagship', ?, ?, 'unverified', ?, ?, datetime('now'))`
          )
          .run(
            locId,
            storeId,
            cand.fullAddress || null,
            cand.country || null,
            cand.province || null,
            cand.city || null,
            cand.district || null,
            cand.ward || null,
            cand.latitude ?? null,
            cand.longitude ?? null,
            googleMapsUrl,
            cand.osmUrl || null,
            cand.coordinatePrecision,
            cand.openingHoursRaw || null,
            cand.reliabilityScore,
            cand.sourceUrl
          );

        this.db
          .prepare(
            `INSERT INTO location_evidence (id, location_id, store_id, evidence_type, raw_value, geocoding_provider, source_url, confidence_level, last_checked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .run(
            `lev_${crypto.randomUUID().slice(0, 10)}`,
            locId,
            storeId,
            cand.sourceType,
            JSON.stringify({ address: cand.fullAddress, lat: cand.latitude, lng: cand.longitude }),
            cand.sourceType === 'osm_overpass' ? 'OpenStreetMap' : null,
            cand.sourceUrl,
            cand.reliabilityScore
          );
      }
    }

    // Record OSM phone / email / social links if present
    const defaultCountry = inferCountryCodeFromHint(cand.country);
    if (cand.phone) {
      const norm = normalizePhoneNumber(cand.phone, defaultCountry);
      if (norm) {
        const cid = `cnt_${crypto.randomUUID().slice(0, 10)}`;
        this.db
          .prepare(
            `INSERT OR IGNORE INTO store_contact_methods (id, store_id, contact_type, raw_value, normalized_value, country_code, source_url, confidence_level, last_checked_at)
             VALUES (?, ?, 'store_phone', ?, ?, ?, ?, 84, datetime('now'))`
          )
          .run(cid, storeId, cand.phone, norm.e164, norm.countryCode, cand.sourceUrl);
      }
    }
    if (cand.email && cand.email.includes('@')) {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO store_contact_methods (id, store_id, contact_type, raw_value, normalized_value, source_url, confidence_level, last_checked_at)
           VALUES (?, ?, 'business_email', ?, ?, ?, 84, datetime('now'))`
        )
        .run(`cnt_${crypto.randomUUID().slice(0, 10)}`, storeId, cand.email, cand.email.toLowerCase(), cand.sourceUrl);
    }
    if (cand.instagramUrl) {
      const handle = cand.instagramUrl.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '');
      const url = cand.instagramUrl.startsWith('http') ? cand.instagramUrl : `https://instagram.com/${handle}`;
      this.db
        .prepare(
          `INSERT OR IGNORE INTO store_social_links (id, store_id, platform, handle, url, source_url, confidence_level, last_checked_at)
           VALUES (?, ?, 'instagram', ?, ?, ?, 84, datetime('now'))`
        )
        .run(`soc_${crypto.randomUUID().slice(0, 10)}`, storeId, handle, url, cand.sourceUrl);
    }
    if (cand.facebookUrl) {
      const url = cand.facebookUrl.startsWith('http') ? cand.facebookUrl : `https://facebook.com/${cand.facebookUrl}`;
      this.db
        .prepare(
          `INSERT OR IGNORE INTO store_social_links (id, store_id, platform, handle, url, source_url, confidence_level, last_checked_at)
           VALUES (?, ?, 'facebook', ?, ?, ?, 84, datetime('now'))`
        )
        .run(`soc_${crypto.randomUUID().slice(0, 10)}`, storeId, null, url, cand.sourceUrl);
    }

    // Classify, check duplicates, compute scores & validate
    this.recomputeStoreIntelligence(storeId, { osmTags: cand.osmTags });
    const duplicateMatches = scanDuplicatesForStore(this.db, storeId);
    if (duplicateMatches > 0) {
      this.recomputeStoreIntelligence(storeId, {});
    }

    return { storeId, isNew, duplicateMatches };
  }

  async executeWebsiteCrawlJob(
    jobId: string,
    storeId: string,
    url: string,
    campaignId?: string | null
  ): Promise<void> {
    const store = this.db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId) as Record<string, unknown> | undefined;
    if (!store) throw new Error(`Store ${storeId} not found`);

    const campaign = campaignId
      ? (this.db.prepare('SELECT crawl_depth, max_pages FROM discovery_campaigns WHERE id = ?').get(campaignId) as
          | { crawl_depth: number; max_pages: number }
          | undefined)
      : undefined;

    this.recordRequest();
    const report = await crawlStoreWebsite({
      url,
      countryHint: (store.country as string | null) || null,
      maxDepth: campaign?.crawl_depth ?? 3,
      maxPages: campaign?.max_pages ?? 10,
      config: this.config,
    });
    if (!report.pages.length) {
      throw new Error(report.errors.at(-1) || 'Không đọc được trang công khai nào.');
    }

    const allPageText: string[] = [];
    const allImageCandidates: ExtractedImageCandidate[] = [];
    let bestDescription: string | null = isStoreDescription(store.description) ? store.description : null;
    let bestSiteName: string | null = null;
    let bestCanonical: string | null = (store.canonical_url as string | null) || null;
    let bestPriceRange: string | null = (store.price_range as string | null) || null;
    let bestHours: string | null = (store.opening_hours_raw as string | null) || null;
    let bestDelivery: string | null = (store.delivery_info as string | null) || null;
    let onlineShopping = Boolean(store.online_shopping_available);
    const servicesSet = new Set<string>(JSON.parse(String(store.services_json || '[]')));
    const knownAddresses = new Map((this.db.prepare(
      'SELECT location_id, address, latitude FROM store_locations WHERE store_id = ?'
    ).all(storeId) as Array<{location_id: string; address: string; latitude: number | null}>)
      .filter((row) => row.address).map((row) => [addressKey(row.address), row]));
    const checkedAddresses = new Set<string>();
    let geocodesLeft = 4;
    let hasPrimaryCoordinates = typeof store.latitude === 'number' && typeof store.longitude === 'number';
    let hasPrimaryAddress = Boolean(store.full_address);

    for (const page of report.pages) {
      this.db
        .prepare(
          `INSERT INTO crawl_pages (id, job_id, store_id, url, canonical_url, page_type, http_status, byte_size, engine_used, duration_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          `pag_${crypto.randomUUID().slice(0, 10)}`,
          jobId,
          storeId,
          page.url,
          page.canonicalUrl,
          page.pageType,
          page.httpStatus,
          page.byteSize,
          report.engineUsed,
          page.durationMs
        );

      const ext = page.extraction;
      allPageText.push(ext.pageTextExcerpt);
      allImageCandidates.push(...ext.images);

      if (ext.siteName && !bestSiteName) bestSiteName = ext.siteName;
      if (ext.canonicalUrl && !bestCanonical) bestCanonical = ext.canonicalUrl;
      if (isStoreDescription(ext.description) && (!bestDescription || page.pageType === 'homepage')) {
        bestDescription = ext.description;
      }
      if (ext.priceRange && !bestPriceRange) bestPriceRange = ext.priceRange;
      if (ext.openingHoursRaw && !bestHours) bestHours = ext.openingHoursRaw;
      if (ext.deliveryInfo && !bestDelivery) bestDelivery = ext.deliveryInfo;
      if (ext.onlineShoppingAvailable) onlineShopping = true;
      ext.services.forEach((s) => servicesSet.add(s));

      // Save provenance source
      this.db
        .prepare(
          `INSERT OR IGNORE INTO store_sources (id, store_id, source_type, source_name, source_url, reliability_score)
           VALUES (?, ?, 'official_website', ?, ?, 90)`
        )
        .run(`src_${crypto.randomUUID().slice(0, 10)}`, storeId, extractDomain(page.url) || 'Official Website', page.url);

      // Save field evidence
      for (const ev of ext.fieldEvidence) {
        this.db
          .prepare(
            `INSERT INTO field_evidence (id, store_id, field_name, field_value, source_url, extraction_method, confidence_level)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(`fev_${crypto.randomUUID().slice(0, 10)}`, storeId, ev.fieldName, ev.fieldValue, page.url, ev.method, ev.confidence);
      }

      // Save social accounts
      for (const soc of ext.socialLinks) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO store_social_links (id, store_id, platform, handle, url, source_url, confidence_level, last_checked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .run(`soc_${crypto.randomUUID().slice(0, 10)}`, storeId, soc.platform, soc.handle, soc.url, soc.sourceUrl, soc.confidenceLevel);
      }

      // Save contacts & contact evidence
      for (const cnt of ext.contacts) {
        const cid = `cnt_${crypto.randomUUID().slice(0, 10)}`;
        const info = this.db
          .prepare(
            `INSERT OR IGNORE INTO store_contact_methods (id, store_id, contact_type, raw_value, normalized_value, country_code, source_url, confidence_level, last_checked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .run(cid, storeId, cnt.contactType, cnt.rawValue, cnt.normalizedValue, cnt.countryCode, cnt.sourceUrl, cnt.confidenceLevel);
        if (info.changes > 0) {
          this.db
            .prepare(
              `INSERT INTO contact_evidence (id, contact_id, store_id, snippet, source_url, confidence_level, last_checked_at)
               VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
            )
            .run(`cev_${crypto.randomUUID().slice(0, 10)}`, cid, storeId, cnt.snippet, cnt.sourceUrl, cnt.confidenceLevel);
        }
      }

      // Save shopping channels
      for (const ch of ext.shoppingChannels) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO store_shopping_channels (id, store_id, channel_type, channel_name, url, source_url, confidence_level, last_checked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .run(`shp_${crypto.randomUUID().slice(0, 10)}`, storeId, ch.channelType, ch.channelName, ch.url, ch.sourceUrl, ch.confidenceLevel);
      }

      // Save discovered branch locations + geocode via Nominatim if coordinates missing
      for (const loc of ext.locations) {
        const key = addressKey(loc.address);
        const existing = knownAddresses.get(key);
        if (existing?.latitude != null || (checkedAddresses.has(key) && loc.latitude === null)) continue;
        checkedAddresses.add(key);
        let lat = loc.latitude;
        let lng = loc.longitude;
        let precision = loc.coordinatePrecision;
        let osmUrl: string | null = null;
        let geocoder: string | null = null;

        if ((lat === null || lng === null) && geocodesLeft > 0) {
          geocodesLeft--;
          const geo = await geocodeAddressNominatim(
            loc.address,
            explicitCity(loc.address) ? null : loc.city || (store.city as string | null),
            loc.country || (store.country as string | null),
            this.config.userAgent
          );
          if (geo) {
            lat = geo.lat;
            lng = geo.lng;
            precision = geo.precision;
            osmUrl = geo.osmUrl;
            geocoder = 'OpenStreetMap Nominatim';
          }
        }

        const mapsUrl = loc.mapUrl || (
          lat !== null && lng !== null
            ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.address)}`);

        const locId = existing?.location_id || `loc_${crypto.randomUUID().slice(0, 10)}`;
        if (existing) {
          if (lat === null || lng === null) continue;
          this.db.prepare(`UPDATE store_locations SET latitude = ?, longitude = ?, maps_url = ?, osm_url = ?,
            coordinate_precision = ?, source_url = ?, branch_name = COALESCE(?, branch_name), last_checked_at = datetime('now')
            WHERE location_id = ?`).run(lat, lng, mapsUrl, osmUrl, precision, loc.sourceUrl, loc.branchName, locId);
        } else this.db
          .prepare(
            `INSERT INTO store_locations (
              location_id, store_id, branch_name, address, country, province, city, district,
              latitude, longitude, maps_url, osm_url, location_type, coordinate_precision,
              opening_hours, verification_status, confidence_level, source_url, last_checked_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'branch', ?, ?, 'unverified', ?, ?, datetime('now'))`
          )
          .run(
            locId,
            storeId,
            loc.branchName || 'Website Location',
            loc.address,
            loc.country || store.country || null,
            loc.province || store.province || null,
            loc.city || explicitCity(loc.address) || store.city || null,
            loc.district || store.district || null,
            lat,
            lng,
            mapsUrl,
            osmUrl,
            precision,
            loc.openingHours || bestHours,
            loc.confidenceLevel,
            loc.sourceUrl
          );
        knownAddresses.set(key, { location_id: locId, address: loc.address, latitude: lat });

        this.db
          .prepare(
            `INSERT INTO location_evidence (id, location_id, store_id, evidence_type, raw_value, geocoding_provider, source_url, confidence_level, last_checked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .run(
            `lev_${crypto.randomUUID().slice(0, 10)}`,
            locId,
            storeId,
            loc.evidenceType,
            loc.address,
            geocoder,
            loc.sourceUrl,
            loc.confidenceLevel
          );

        // Fill primary store address/coordinates if previously empty
        if (!hasPrimaryAddress || (!hasPrimaryCoordinates && lat !== null && lng !== null)) {
          this.db
            .prepare(
              `UPDATE stores SET full_address = ?, latitude = ?, longitude = ?,
               coordinate_precision = ?, google_maps_url = ?, osm_url = ?
               WHERE id = ?`
            )
            .run(loc.address, lat, lng, precision, mapsUrl, osmUrl, storeId);
          hasPrimaryAddress = true;
          hasPrimaryCoordinates = lat !== null && lng !== null;
        }
      }
    }

    // Update core store metadata with extracted real facts
    const updatedName =
      bestSiteName && String(store.name).toLowerCase() === extractDomain(url)?.split('.')[0]
        ? bestSiteName
        : String(store.name);

    this.db
      .prepare(
        `UPDATE stores SET
          name = ?,
          normalized_name = ?,
          description = ?,
          canonical_url = ?,
          price_range = ?,
          opening_hours_raw = ?,
          delivery_info = ?,
          online_shopping_available = ?,
          services_json = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(
        updatedName,
        normalizeStoreName(updatedName),
        bestDescription,
        bestCanonical,
        bestPriceRange,
        bestHours,
        bestDelivery,
        onlineShopping ? 1 : 0,
        JSON.stringify(Array.from(servicesSet)),
        storeId
      );

    // Download & process real images using Sharp
    if (allImageCandidates.length > 0) {
      await downloadAndCollectImages({
        db: this.db,
        imageDir: this.config.imageDir,
        storeId,
        candidates: allImageCandidates,
        userAgent: this.config.userAgent,
        maxImages: 6,
      });
    }

    if (campaignId) {
      this.db
        .prepare(`UPDATE discovery_campaigns SET extracted_count = extracted_count + 1, updated_at = datetime('now') WHERE id = ?`)
        .run(campaignId);
    }

    this.recomputeStoreIntelligence(storeId, {
      pageText: allPageText.join(' '),
      websiteHttpStatus: report.httpStatus,
    });
    scanDuplicatesForStore(this.db, storeId);
  }

  recomputeStoreIntelligence(
    storeId: string,
    extra: { pageText?: string; osmTags?: Record<string, string>; websiteHttpStatus?: number | null }
  ): void {
    const store = this.db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId) as Record<string, unknown> | undefined;
    if (!store) return;

    const classification = classifyFashionStore({
      name: String(store.name || ''),
      description: (store.description as string | null) || null,
      pageText: extra.pageText,
      osmTags: extra.osmTags,
    });

    if (classification.categories.length > 0) {
      const insertCat = this.db.prepare(
        `INSERT INTO store_categories (id, store_id, category_slug, category_name, confidence, matched_keywords_json, rule_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(store_id, category_slug) DO UPDATE SET
           confidence = MAX(store_categories.confidence, excluded.confidence),
           matched_keywords_json = excluded.matched_keywords_json`
      );
      for (const cat of classification.categories) {
        insertCat.run(
          `cat_${crypto.randomUUID().slice(0, 10)}`,
          storeId,
          cat.slug,
          cat.name,
          cat.confidence,
          JSON.stringify(cat.matchedKeywords),
          cat.ruleId
        );
      }
    }

    const existingCats = this.db
      .prepare('SELECT category_slug, confidence FROM store_categories WHERE store_id = ? ORDER BY confidence DESC')
      .all(storeId) as Array<{ category_slug: string; confidence: number }>;

    const primaryCategory = existingCats[0]?.category_slug || (store.primary_category as string | null) || null;
    const topCategoryConfidence = existingCats[0]?.confidence || 0;

    const phoneCount = (
      this.db
        .prepare("SELECT COUNT(*) as c FROM store_contact_methods WHERE store_id = ? AND contact_type != 'business_email'")
        .get(storeId) as { c: number }
    ).c;
    const emailCount = (
      this.db
        .prepare("SELECT COUNT(*) as c FROM store_contact_methods WHERE store_id = ? AND contact_type = 'business_email'")
        .get(storeId) as { c: number }
    ).c;
    const socialCount = (
      this.db.prepare('SELECT COUNT(*) as c FROM store_social_links WHERE store_id = ?').get(storeId) as { c: number }
    ).c;
    const shoppingCount = (
      this.db.prepare('SELECT COUNT(*) as c FROM store_shopping_channels WHERE store_id = ?').get(storeId) as { c: number }
    ).c;
    const imageCount = (
      this.db.prepare('SELECT COUNT(*) as c FROM store_images WHERE store_id = ? AND is_broken = 0').get(storeId) as { c: number }
    ).c;
    const sourceStats = this.db
      .prepare('SELECT COUNT(*) as c, AVG(reliability_score) as avgRel, MAX(reliability_score) as maxRel FROM store_sources WHERE store_id = ?')
      .get(storeId) as { c: number; avgRel: number | null; maxRel: number | null };
    const locEvCount = (
      this.db.prepare('SELECT COUNT(*) as c FROM location_evidence WHERE store_id = ?').get(storeId) as { c: number }
    ).c;
    const verifiedLocCount = (
      this.db
        .prepare("SELECT COUNT(*) as c FROM store_locations WHERE store_id = ? AND verification_status = 'verified'")
        .get(storeId) as { c: number }
    ).c;
    const dupRow = this.db
      .prepare(
        `SELECT MAX(similarity_score) as maxSim FROM duplicate_candidates
         WHERE (store_a_id = ? OR store_b_id = ?) AND status = 'pending'`
      )
      .get(storeId, storeId) as { maxSim: number | null };

    const scores = computeStoreScores({
      name: String(store.name || ''),
      description: (store.description as string | null) || null,
      fullAddress: (store.full_address as string | null) || null,
      city: (store.city as string | null) || null,
      country: (store.country as string | null) || null,
      latitude: store.latitude as number | null,
      longitude: store.longitude as number | null,
      coordinatePrecision: (store.coordinate_precision as 'exact_storefront' | 'approximate_area' | 'none') || 'none',
      openingHoursCount: store.opening_hours_raw ? 1 : 0,
      phoneCount,
      emailCount,
      socialCount,
      shoppingChannelCount: shoppingCount,
      website: (store.website as string | null) || null,
      imageCount,
      hasCoverImage: Boolean(store.cover_image_id),
      categoryCount: existingCats.length,
      topCategoryConfidence,
      sourceReliabilityAvg: sourceStats.avgRel ?? 60,
      hasVerifiedLocation: verifiedLocCount > 0,
      hasIndependentSignals: ['independent-fashion-brands', 'local-fashion-designers', 'vintage-stores', 'thrift-stores'].includes(
        primaryCategory || ''
      ),
      websiteReachable: Boolean(extra.websiteHttpStatus && extra.websiteHttpStatus < 400),
    });

    const validation = validateStoreRecord({
      name: String(store.name || ''),
      website: (store.website as string | null) || null,
      websiteHttpStatus: extra.websiteHttpStatus,
      fullAddress: (store.full_address as string | null) || null,
      city: (store.city as string | null) || null,
      country: (store.country as string | null) || null,
      latitude: store.latitude as number | null,
      longitude: store.longitude as number | null,
      coordinatePrecision: (store.coordinate_precision as 'exact_storefront' | 'approximate_area' | 'none') || 'none',
      hasLocationEvidence: locEvCount > 0,
      isOnlineOnly: Boolean(store.is_online_only),
      duplicateProbability: dupRow.maxSim || 0,
      imageCount,
      sourceCount: sourceStats.c,
      maxSourceReliability: sourceStats.maxRel || 0,
      topCategoryConfidence,
      updatedAt: (store.updated_at as string | null) || null,
    });

    // Preserve explicit human verification / rejection states
    const currentStatus = String(store.verification_status || 'pending');
    const nextStatus =
      currentStatus === 'verified' || currentStatus === 'rejected'
        ? currentStatus
        : validation.recommendedStatus;

    const existingStyleTags = JSON.parse(String(store.style_tags_json || '[]')) as string[];
    const mergedStyles = Array.from(new Set([...existingStyleTags, ...classification.styleTags]));

    this.db
      .prepare(
        `UPDATE stores SET
          primary_category = ?,
          style_tags_json = ?,
          classification_evidence_json = ?,
          image_status = ?,
          verification_status = ?,
          data_quality_score = ?,
          discovery_score = ?,
          verification_confidence = ?,
          completeness_overall = ?,
          completeness_location = ?,
          completeness_contact = ?,
          completeness_social = ?,
          completeness_shopping = ?,
          completeness_image = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(
        primaryCategory,
        JSON.stringify(mergedStyles),
        JSON.stringify(classification.evidence),
        imageCount > 0 ? 'has_images' : 'missing_image',
        nextStatus,
        scores.dataQualityScore,
        scores.discoveryScore,
        scores.verificationConfidence,
        scores.completeness.overall,
        scores.completeness.location,
        scores.completeness.contact,
        scores.completeness.social,
        scores.completeness.shopping,
        scores.completeness.image,
        storeId
      );

    this.db
      .prepare(
        `INSERT INTO validation_results (id, store_id, overall_passed, recommended_status, checks_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        `val_${crypto.randomUUID().slice(0, 10)}`,
        storeId,
        validation.overallPassed ? 1 : 0,
        validation.recommendedStatus,
        JSON.stringify(validation.checks)
      );
  }
}
