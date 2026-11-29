import path from 'node:path';
import fs from 'node:fs';

export interface ScoutConfig {
  port: number;
  nodeEnv: string;
  dataDir: string;
  dbPath: string;
  imageDir: string;
  backupDir: string;
  exportDir: string;
  userAgent: string;
  maxConcurrency: number;
  requestsPerMinute: number;
  maxPageBytes: number;
  enablePlaywrightFallback: boolean;
  backupIntervalHours: number;
  adminEmailEnv: string;
  adminPasscodeEnv: string;
  braveSearchApiKey: string;
  serperApiKey: string;
  customSearchEndpoint: string;
  customSearchApiKey: string;
}

export function loadConfig(): ScoutConfig {
  const dataDir = path.resolve(process.cwd(), process.env.SCOUT_DATA_DIR || './data');
  const dbPath = path.resolve(process.cwd(), process.env.SCOUT_DB_PATH || path.join(dataDir, 'scout.db'));
  const imageDir = path.resolve(process.cwd(), process.env.SCOUT_IMAGE_DIR || path.join(dataDir, 'images'));
  const backupDir = path.resolve(process.cwd(), process.env.SCOUT_BACKUP_DIR || path.join(dataDir, 'backups'));
  const exportDir = path.resolve(process.cwd(), process.env.SCOUT_EXPORT_DIR || path.join(dataDir, 'exports'));

  for (const dir of [dataDir, path.dirname(dbPath), imageDir, backupDir, exportDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return {
    port: Number(process.env.PORT || 3000),
    nodeEnv: process.env.NODE_ENV || 'development',
    dataDir,
    dbPath,
    imageDir,
    backupDir,
    exportDir,
    userAgent:
      process.env.SCOUT_USER_AGENT ||
      'LocalfitScoutBot/1.0 (+https://localfit.vn/scout; fashion-discovery-index)',
    maxConcurrency: Math.max(1, Math.min(8, Number(process.env.SCOUT_MAX_CONCURRENCY || 2))),
    requestsPerMinute: Math.max(6, Math.min(120, Number(process.env.SCOUT_REQUESTS_PER_MINUTE || 30))),
    maxPageBytes: Math.max(512_000, Number(process.env.SCOUT_MAX_PAGE_BYTES || 3 * 1024 * 1024)),
    enablePlaywrightFallback: process.env.SCOUT_ENABLE_PLAYWRIGHT_FALLBACK === 'true',
    backupIntervalHours: Math.max(1, Number(process.env.SCOUT_BACKUP_INTERVAL_HOURS || 24)),
    adminEmailEnv: (process.env.SCOUT_ADMIN_EMAIL || '').trim(),
    adminPasscodeEnv: (process.env.SCOUT_ADMIN_PASSCODE || '').trim(),
    braveSearchApiKey: (process.env.BRAVE_SEARCH_API_KEY || '').trim(),
    serperApiKey: (process.env.SERPER_API_KEY || '').trim(),
    customSearchEndpoint: (process.env.CUSTOM_SEARCH_ENDPOINT || '').trim(),
    customSearchApiKey: (process.env.CUSTOM_SEARCH_API_KEY || '').trim(),
  };
}
