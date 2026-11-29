import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { resolveConfinedPath } from '../security/ssrf';

export type ScoutDatabase = Database.Database;

const MIGRATIONS: Array<{ id: number; name: string; sql: string }> = [
  {
    id: 1,
    name: 'initial_scout_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS admin_users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'reviewer', 'viewer')),
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id);

      CREATE TABLE IF NOT EXISTS discovery_campaigns (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        country TEXT NOT NULL,
        city TEXT NOT NULL,
        neighborhoods_json TEXT NOT NULL DEFAULT '[]',
        keywords_json TEXT NOT NULL DEFAULT '[]',
        categories_json TEXT NOT NULL DEFAULT '[]',
        seed_urls_json TEXT NOT NULL DEFAULT '[]',
        max_pages INTEGER NOT NULL DEFAULT 3,
        crawl_depth INTEGER NOT NULL DEFAULT 2,
        max_requests INTEGER NOT NULL DEFAULT 40,
        schedule_interval_minutes INTEGER NOT NULL DEFAULT 1440,
        enabled INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'paused', 'stopped', 'completed', 'failed')),
        discovered_count INTEGER NOT NULL DEFAULT 0,
        extracted_count INTEGER NOT NULL DEFAULT 0,
        duplicate_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        last_run_at TEXT,
        next_run_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS discovery_queries (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES discovery_campaigns(id) ON DELETE CASCADE,
        query_text TEXT NOT NULL,
        category TEXT,
        language TEXT NOT NULL DEFAULT 'en',
        source_adapter TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'skipped')),
        results_count INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        executed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_discovery_queries_campaign ON discovery_queries(campaign_id, status);

      CREATE TABLE IF NOT EXISTS stores (
        id TEXT PRIMARY KEY,
        campaign_id TEXT REFERENCES discovery_campaigns(id) ON DELETE SET NULL,
        slug TEXT NOT NULL,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        description TEXT,
        tagline TEXT,
        primary_category TEXT,
        style_tags_json TEXT NOT NULL DEFAULT '[]',
        brands_carried_json TEXT NOT NULL DEFAULT '[]',
        services_json TEXT NOT NULL DEFAULT '[]',
        characteristics_json TEXT NOT NULL DEFAULT '[]',
        price_range TEXT,
        price_tier TEXT CHECK (price_tier IN ('budget', 'mid', 'premium', 'luxury') OR price_tier IS NULL),
        website TEXT,
        website_domain TEXT,
        canonical_url TEXT,
        country TEXT,
        province TEXT,
        city TEXT,
        district TEXT,
        ward TEXT,
        full_address TEXT,
        latitude REAL,
        longitude REAL,
        coordinate_precision TEXT NOT NULL DEFAULT 'none' CHECK (coordinate_precision IN ('exact_storefront', 'approximate_area', 'none')),
        google_maps_url TEXT,
        osm_url TEXT,
        opening_hours_raw TEXT,
        opening_hours_json TEXT NOT NULL DEFAULT '[]',
        has_physical_store INTEGER NOT NULL DEFAULT 1,
        is_online_only INTEGER NOT NULL DEFAULT 0,
        online_shopping_available INTEGER NOT NULL DEFAULT 0,
        delivery_info TEXT,
        cover_image_id TEXT,
        image_status TEXT NOT NULL DEFAULT 'missing_image' CHECK (image_status IN ('has_images', 'missing_image')),
        verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'needs_correction', 'duplicate', 'incomplete')),
        data_quality_score INTEGER NOT NULL DEFAULT 0,
        discovery_score INTEGER NOT NULL DEFAULT 0,
        verification_confidence INTEGER NOT NULL DEFAULT 0,
        completeness_overall INTEGER NOT NULL DEFAULT 0,
        completeness_location INTEGER NOT NULL DEFAULT 0,
        completeness_contact INTEGER NOT NULL DEFAULT 0,
        completeness_social INTEGER NOT NULL DEFAULT 0,
        completeness_shopping INTEGER NOT NULL DEFAULT 0,
        completeness_image INTEGER NOT NULL DEFAULT 0,
        classification_evidence_json TEXT NOT NULL DEFAULT '[]',
        merged_into_store_id TEXT REFERENCES stores(id) ON DELETE SET NULL,
        last_verified_at TEXT,
        discovered_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_stores_status ON stores(verification_status);
      CREATE INDEX IF NOT EXISTS idx_stores_domain ON stores(website_domain);
      CREATE INDEX IF NOT EXISTS idx_stores_norm_name ON stores(normalized_name);
      CREATE INDEX IF NOT EXISTS idx_stores_geo ON stores(country, city);
      CREATE INDEX IF NOT EXISTS idx_stores_campaign ON stores(campaign_id);

      CREATE TABLE IF NOT EXISTS store_categories (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        category_slug TEXT NOT NULL,
        category_name TEXT NOT NULL,
        confidence INTEGER NOT NULL DEFAULT 50,
        matched_keywords_json TEXT NOT NULL DEFAULT '[]',
        rule_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(store_id, category_slug)
      );
      CREATE INDEX IF NOT EXISTS idx_store_categories_store ON store_categories(store_id);

      CREATE TABLE IF NOT EXISTS store_locations (
        location_id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        branch_name TEXT,
        address TEXT,
        country TEXT,
        province TEXT,
        city TEXT,
        district TEXT,
        ward TEXT,
        latitude REAL,
        longitude REAL,
        maps_url TEXT,
        osm_url TEXT,
        location_type TEXT NOT NULL DEFAULT 'flagship' CHECK (location_type IN ('flagship', 'branch', 'showroom', 'warehouse', 'online_only', 'approximate_area')),
        coordinate_precision TEXT NOT NULL DEFAULT 'none' CHECK (coordinate_precision IN ('exact_storefront', 'approximate_area', 'none')),
        opening_hours TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified', 'unverified', 'needs_review', 'rejected')),
        confidence_level INTEGER NOT NULL DEFAULT 0,
        source_url TEXT,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_checked_at TEXT,
        last_verified_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_store_locations_store ON store_locations(store_id);

      CREATE TABLE IF NOT EXISTS location_evidence (
        id TEXT PRIMARY KEY,
        location_id TEXT NOT NULL REFERENCES store_locations(location_id) ON DELETE CASCADE,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        evidence_type TEXT NOT NULL,
        raw_value TEXT NOT NULL,
        geocoding_provider TEXT,
        source_url TEXT,
        confidence_level INTEGER NOT NULL DEFAULT 50,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_checked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_location_evidence_store ON location_evidence(store_id);

      CREATE TABLE IF NOT EXISTS store_social_links (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        platform TEXT NOT NULL CHECK (platform IN ('instagram', 'facebook', 'tiktok', 'zalo', 'whatsapp', 'youtube', 'pinterest', 'threads', 'other')),
        handle TEXT,
        url TEXT NOT NULL,
        source_url TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified', 'unverified', 'rejected')),
        confidence_level INTEGER NOT NULL DEFAULT 60,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_checked_at TEXT,
        UNIQUE(store_id, platform, url)
      );
      CREATE INDEX IF NOT EXISTS idx_store_social_store ON store_social_links(store_id);
      CREATE INDEX IF NOT EXISTS idx_store_social_url ON store_social_links(url);

      CREATE TABLE IF NOT EXISTS store_contact_methods (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        contact_type TEXT NOT NULL CHECK (contact_type IN ('store_phone', 'customer_support', 'sales_hotline', 'whatsapp', 'zalo', 'business_email')),
        raw_value TEXT NOT NULL,
        normalized_value TEXT NOT NULL,
        country_code TEXT,
        source_url TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified', 'unverified', 'rejected')),
        confidence_level INTEGER NOT NULL DEFAULT 60,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_checked_at TEXT,
        UNIQUE(store_id, contact_type, normalized_value)
      );
      CREATE INDEX IF NOT EXISTS idx_store_contacts_store ON store_contact_methods(store_id);
      CREATE INDEX IF NOT EXISTS idx_store_contacts_norm ON store_contact_methods(normalized_value);

      CREATE TABLE IF NOT EXISTS contact_evidence (
        id TEXT PRIMARY KEY,
        contact_id TEXT NOT NULL REFERENCES store_contact_methods(id) ON DELETE CASCADE,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        snippet TEXT NOT NULL,
        source_url TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified',
        confidence_level INTEGER NOT NULL DEFAULT 60,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_checked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_contact_evidence_store ON contact_evidence(store_id);

      CREATE TABLE IF NOT EXISTS store_shopping_channels (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        channel_type TEXT NOT NULL CHECK (channel_type IN ('official_website', 'online_ordering', 'shopee', 'tiktok_shop', 'lazada', 'instagram_shop', 'marketplace_other')),
        channel_name TEXT NOT NULL,
        url TEXT NOT NULL,
        source_url TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified', 'unverified', 'rejected')),
        confidence_level INTEGER NOT NULL DEFAULT 60,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_checked_at TEXT,
        UNIQUE(store_id, channel_type, url)
      );
      CREATE INDEX IF NOT EXISTS idx_store_shopping_store ON store_shopping_channels(store_id);

      CREATE TABLE IF NOT EXISTS store_images (
        image_id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        original_url TEXT NOT NULL,
        source_page_url TEXT NOT NULL,
        local_storage_path TEXT NOT NULL,
        thumbnail_path TEXT,
        preview_path TEXT,
        image_type TEXT NOT NULL DEFAULT 'product' CHECK (image_type IN ('storefront', 'interior', 'product', 'collection', 'lifestyle', 'logo', 'cover')),
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0,
        file_size INTEGER NOT NULL DEFAULT 0,
        format TEXT NOT NULL DEFAULT 'unknown',
        sha256 TEXT NOT NULL,
        perceptual_hash TEXT NOT NULL,
        alt_text TEXT,
        attribution TEXT,
        rights_status TEXT NOT NULL DEFAULT 'rights_unknown' CHECK (rights_status IN ('permitted', 'internal_review_only', 'rights_unknown', 'restricted')),
        is_cover INTEGER NOT NULL DEFAULT 0,
        is_broken INTEGER NOT NULL DEFAULT 0,
        is_duplicate INTEGER NOT NULL DEFAULT 0,
        duplicate_of_image_id TEXT,
        collected_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_store_images_store ON store_images(store_id);
      CREATE INDEX IF NOT EXISTS idx_store_images_sha ON store_images(sha256);
      CREATE INDEX IF NOT EXISTS idx_store_images_phash ON store_images(perceptual_hash);

      CREATE TABLE IF NOT EXISTS store_sources (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        source_type TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_url TEXT NOT NULL,
        external_id TEXT,
        reliability_score INTEGER NOT NULL DEFAULT 60,
        raw_payload_json TEXT,
        collected_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(store_id, source_url)
      );
      CREATE INDEX IF NOT EXISTS idx_store_sources_store ON store_sources(store_id);

      CREATE TABLE IF NOT EXISTS field_evidence (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        field_name TEXT NOT NULL,
        field_value TEXT NOT NULL,
        source_url TEXT NOT NULL,
        extraction_method TEXT NOT NULL,
        confidence_level INTEGER NOT NULL DEFAULT 70,
        collected_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_field_evidence_store ON field_evidence(store_id);

      CREATE TABLE IF NOT EXISTS crawl_jobs (
        id TEXT PRIMARY KEY,
        campaign_id TEXT REFERENCES discovery_campaigns(id) ON DELETE CASCADE,
        job_type TEXT NOT NULL CHECK (job_type IN ('discovery', 'website_crawl', 'image_collection', 'reverify')),
        target_url TEXT,
        payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        next_retry_at TEXT,
        checkpoint_json TEXT,
        error_message TEXT,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_crawl_jobs_status ON crawl_jobs(status, next_retry_at);
      CREATE INDEX IF NOT EXISTS idx_crawl_jobs_campaign ON crawl_jobs(campaign_id, status);

      CREATE TABLE IF NOT EXISTS crawl_pages (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES crawl_jobs(id) ON DELETE CASCADE,
        store_id TEXT REFERENCES stores(id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        canonical_url TEXT,
        page_type TEXT NOT NULL DEFAULT 'other',
        http_status INTEGER,
        content_type TEXT,
        byte_size INTEGER DEFAULT 0,
        engine_used TEXT NOT NULL DEFAULT 'cheerio',
        duration_ms INTEGER DEFAULT 0,
        error_message TEXT,
        crawled_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_crawl_pages_job ON crawl_pages(job_id);
      CREATE INDEX IF NOT EXISTS idx_crawl_pages_store ON crawl_pages(store_id);

      CREATE TABLE IF NOT EXISTS duplicate_candidates (
        id TEXT PRIMARY KEY,
        store_a_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        store_b_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        similarity_score INTEGER NOT NULL,
        reasons_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'merged', 'dismissed')),
        resolved_by TEXT,
        resolved_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(store_a_id, store_b_id)
      );
      CREATE INDEX IF NOT EXISTS idx_duplicate_candidates_status ON duplicate_candidates(status);

      CREATE TABLE IF NOT EXISTS validation_results (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        overall_passed INTEGER NOT NULL DEFAULT 0,
        recommended_status TEXT NOT NULL,
        checks_json TEXT NOT NULL DEFAULT '[]',
        validated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_validation_results_store ON validation_results(store_id, validated_at DESC);

      CREATE TABLE IF NOT EXISTS export_jobs (
        id TEXT PRIMARY KEY,
        export_format TEXT NOT NULL CHECK (export_format IN ('json', 'csv', 'zip')),
        scope TEXT NOT NULL,
        store_count INTEGER NOT NULL DEFAULT 0,
        image_count INTEGER NOT NULL DEFAULT 0,
        dry_run INTEGER NOT NULL DEFAULT 0,
        validation_errors_json TEXT NOT NULL DEFAULT '[]',
        output_path TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS system_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
        component TEXT NOT NULL,
        message TEXT NOT NULL,
        context_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_system_logs_level ON system_logs(level, created_at DESC);

      CREATE TABLE IF NOT EXISTS scheduler_runs (
        id TEXT PRIMARY KEY,
        task_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
        details TEXT,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT,
        actor_email TEXT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        details_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
    `,
  },
  {
    id: 2,
    name: 'normalize_geo_aliases_and_osm_categories',
    sql: `
      UPDATE stores
      SET country = 'Vietnam'
      WHERE lower(trim(country)) IN ('việt nam', 'viet nam', 'vn');

      UPDATE stores
      SET city = 'Ho Chi Minh City'
      WHERE lower(trim(city)) IN ('thành phố hồ chí minh', 'tp. hồ chí minh', 'tp hcm', 'hcmc', 'saigon', 'sài gòn');

      UPDATE store_locations
      SET country = 'Vietnam'
      WHERE lower(trim(country)) IN ('việt nam', 'viet nam', 'vn');

      UPDATE store_locations
      SET city = 'Ho Chi Minh City'
      WHERE lower(trim(city)) IN ('thành phố hồ chí minh', 'tp. hồ chí minh', 'tp hcm', 'hcmc', 'saigon', 'sài gòn');

      UPDATE stores
      SET primary_category = 'multi-brand-fashion-stores'
      WHERE primary_category IS NULL
        AND osm_url IS NOT NULL;
    `,
  },
];

export function initDatabase(dbPath: string): ScoutDatabase {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: number }>).map((r) => r.id)
  );

  for (const migration of MIGRATIONS) {
    if (!applied.has(migration.id)) {
      const tx = db.transaction(() => {
        db.exec(migration.sql);
        db.prepare('INSERT INTO schema_migrations (id, name) VALUES (?, ?)').run(migration.id, migration.name);
      });
      tx();
    }
  }

  return db;
}

export async function createDatabaseBackup(
  db: ScoutDatabase,
  backupDir: string
): Promise<{ filename: string; fullPath: string; sizeBytes: number; createdAt: string }> {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `scout-backup-${stamp}.db`;
  const fullPath = resolveConfinedPath(backupDir, filename);
  await db.backup(fullPath);
  const stat = fs.statSync(fullPath);
  return {
    filename,
    fullPath,
    sizeBytes: stat.size,
    createdAt: new Date().toISOString(),
  };
}

export function listDatabaseBackups(backupDir: string): Array<{
  filename: string;
  sizeBytes: number;
  createdAt: string;
}> {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.db'))
    .map((filename) => {
      const fullPath = resolveConfinedPath(backupDir, filename);
      const stat = fs.statSync(fullPath);
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function verifyBackupIntegrity(backupDir: string, filename: string): {
  valid: boolean;
  storeCount: number;
  campaignCount: number;
} {
  const fullPath = resolveConfinedPath(backupDir, filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error('Backup file not found');
  }
  const testDb = new Database(fullPath, { readonly: true });
  try {
    const check = testDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const valid = check.length > 0 && check[0].integrity_check === 'ok';
    const storeCount = (testDb.prepare('SELECT COUNT(*) as c FROM stores').get() as { c: number }).c;
    const campaignCount = (testDb.prepare('SELECT COUNT(*) as c FROM discovery_campaigns').get() as { c: number }).c;
    return { valid, storeCount, campaignCount };
  } finally {
    testDb.close();
  }
}

export function logSystem(
  db: ScoutDatabase,
  level: 'info' | 'warn' | 'error',
  component: string,
  message: string,
  context?: Record<string, unknown>
): void {
  try {
    db.prepare(
      'INSERT INTO system_logs (level, component, message, context_json) VALUES (?, ?, ?, ?)'
    ).run(level, component, message, context ? JSON.stringify(context) : null);
  } catch {
    // Do not throw if logging fails during shutdown
  }
}

export function logAudit(
  db: ScoutDatabase,
  params: {
    actorId?: string | null;
    actorEmail?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    details?: Record<string, unknown>;
  }
): void {
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(
    'INSERT INTO audit_logs (id, actor_id, actor_email, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    params.actorId || null,
    params.actorEmail || null,
    params.action,
    params.entityType,
    params.entityId,
    params.details ? JSON.stringify(params.details) : null
  );
}
