import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { ScoutDatabase } from '../db/database';
import { assertSafeExternalUrl, resolveConfinedPath } from '../security/ssrf';
import type { ExtractedImageCandidate, ImageCategory } from './extractors';

export type ImageRightsStatus =
  | 'permitted'
  | 'internal_review_only'
  | 'rights_unknown'
  | 'restricted';

export interface ProcessedImageRecord {
  imageId: string;
  storeId: string;
  originalUrl: string;
  sourcePageUrl: string;
  localStoragePath: string;
  thumbnailPath: string;
  previewPath: string;
  imageType: ImageCategory;
  width: number;
  height: number;
  fileSize: number;
  format: string;
  sha256: string;
  perceptualHash: string;
  altText: string | null;
  attribution: string | null;
  rightsStatus: ImageRightsStatus;
  isDuplicate: boolean;
  duplicateOfImageId: string | null;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MIN_DIMENSION = 180;
const MIN_COVER_WIDTH = 400;
const MIN_COVER_HEIGHT = 260;

export async function computePerceptualDHash(buffer: Buffer): Promise<string> {
  // 9x8 grayscale difference hash (64-bit hex) using Sharp
  const { data } = await sharp(buffer)
    .greyscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = '';
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = data[row * 9 + col];
      const right = data[row * 9 + col + 1];
      bits += left > right ? '1' : '0';
    }
  }

  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (xor) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist;
}

export function inferInitialRightsStatus(sourceUrl: string): ImageRightsStatus {
  const lower = sourceUrl.toLowerCase();
  // Never assume public website photography is automatically permitted for republication
  if (lower.includes('wikimedia.org') || lower.includes('commons.wikipedia.org')) {
    return 'permitted';
  }
  if (lower.includes('instagram.com') || lower.includes('fbcdn.net') || lower.includes('tiktokcdn')) {
    return 'restricted';
  }
  return 'rights_unknown';
}

export async function processAndStoreImageBuffer(params: {
  db: ScoutDatabase;
  imageDir: string;
  storeId: string;
  candidate: ExtractedImageCandidate;
  buffer: Buffer;
  attribution?: string | null;
  rightsStatus?: ImageRightsStatus;
}): Promise<ProcessedImageRecord | null> {
  const { db, imageDir, storeId, candidate, buffer } = params;
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;

  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(buffer).metadata();
  } catch {
    return null;
  }

  const width = meta.width || 0;
  const height = meta.height || 0;
  const format = meta.format || 'unknown';
  if (!['jpeg', 'png', 'webp', 'avif', 'gif'].includes(format)) return null;
  if (width < MIN_DIMENSION || height < MIN_DIMENSION) return null;

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const perceptualHash = await computePerceptualDHash(buffer);

  // Check exact SHA-256 duplicate or perceptual near-duplicate
  const exactDup = db
    .prepare('SELECT image_id, store_id FROM store_images WHERE sha256 = ? LIMIT 1')
    .get(sha256) as { image_id: string; store_id: string } | undefined;

  if (exactDup && exactDup.store_id === storeId) {
    // Already collected for this store
    return null;
  }

  let duplicateOfImageId: string | null = exactDup ? exactDup.image_id : null;
  if (!duplicateOfImageId) {
    const recentHashes = db
      .prepare('SELECT image_id, perceptual_hash FROM store_images WHERE store_id = ? LIMIT 50')
      .all(storeId) as Array<{ image_id: string; perceptual_hash: string }>;
    for (const row of recentHashes) {
      if (hammingDistanceHex(perceptualHash, row.perceptual_hash) <= 4) {
        duplicateOfImageId = row.image_id;
        break;
      }
    }
  }

  const imageId = `img_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const safeStoreFolder = storeId.replace(/[^a-zA-Z0-9_-]/g, '');
  const storeFolderAbs = resolveConfinedPath(imageDir, safeStoreFolder);
  fs.mkdirSync(storeFolderAbs, { recursive: true });

  const origRel = path.posix.join(safeStoreFolder, `${imageId}.webp`);
  const previewRel = path.posix.join(safeStoreFolder, `${imageId}_preview.webp`);
  const thumbRel = path.posix.join(safeStoreFolder, `${imageId}_thumb.webp`);

  const origAbs = resolveConfinedPath(imageDir, origRel);
  const previewAbs = resolveConfinedPath(imageDir, previewRel);
  const thumbAbs = resolveConfinedPath(imageDir, thumbRel);

  // Normalize & optimize output using Sharp (never storing binaries in SQLite)
  const optimized = await sharp(buffer)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 84 })
    .toFile(origAbs);

  await sharp(buffer)
    .rotate()
    .resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(previewAbs);

  await sharp(buffer)
    .rotate()
    .resize({ width: 420, height: 420, fit: 'cover' })
    .webp({ quality: 76 })
    .toFile(thumbAbs);

  const rightsStatus = params.rightsStatus || inferInitialRightsStatus(candidate.url);
  const isDuplicate = duplicateOfImageId !== null;

  db.prepare(
    `INSERT INTO store_images (
      image_id, store_id, original_url, source_page_url,
      local_storage_path, thumbnail_path, preview_path,
      image_type, width, height, file_size, format,
      sha256, perceptual_hash, alt_text, attribution,
      rights_status, is_cover, is_broken, is_duplicate, duplicate_of_image_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
  ).run(
    imageId,
    storeId,
    candidate.url,
    candidate.sourcePageUrl,
    origRel,
    thumbRel,
    previewRel,
    candidate.imageType,
    width,
    height,
    optimized.size,
    format,
    sha256,
    perceptualHash,
    candidate.altText || null,
    params.attribution || null,
    rightsStatus,
    isDuplicate ? 1 : 0,
    duplicateOfImageId
  );

  // Auto-select cover only if none set and image meets minimum cover resolution & is not a logo
  const currentStore = db
    .prepare('SELECT cover_image_id FROM stores WHERE id = ?')
    .get(storeId) as { cover_image_id: string | null } | undefined;

  if (
    currentStore &&
    !currentStore.cover_image_id &&
    !isDuplicate &&
    candidate.imageType !== 'logo' &&
    width >= MIN_COVER_WIDTH &&
    height >= MIN_COVER_HEIGHT
  ) {
    db.prepare('UPDATE store_images SET is_cover = 1 WHERE image_id = ?').run(imageId);
    db.prepare(
      `UPDATE stores SET cover_image_id = ?, image_status = 'has_images', updated_at = datetime('now') WHERE id = ?`
    ).run(imageId, storeId);
  } else {
    db.prepare(
      `UPDATE stores SET image_status = 'has_images', updated_at = datetime('now') WHERE id = ?`
    ).run(storeId);
  }

  return {
    imageId,
    storeId,
    originalUrl: candidate.url,
    sourcePageUrl: candidate.sourcePageUrl,
    localStoragePath: origRel,
    thumbnailPath: thumbRel,
    previewPath: previewRel,
    imageType: candidate.imageType,
    width,
    height,
    fileSize: optimized.size,
    format,
    sha256,
    perceptualHash,
    altText: candidate.altText || null,
    attribution: params.attribution || null,
    rightsStatus,
    isDuplicate,
    duplicateOfImageId,
  };
}

export async function downloadAndCollectImages(params: {
  db: ScoutDatabase;
  imageDir: string;
  storeId: string;
  candidates: ExtractedImageCandidate[];
  userAgent: string;
  maxImages?: number;
}): Promise<{ collected: number; failed: number }> {
  const limit = params.maxImages ?? 6;
  let collected = 0;
  let failed = 0;

  for (const candidate of params.candidates) {
    if (collected >= limit) break;
    // Skip platforms that restrict hotlinking / scraping behind login walls
    if (/(instagram\.com|fbcdn\.net|tiktok\.com)/i.test(candidate.url)) {
      continue;
    }

    try {
      await assertSafeExternalUrl(candidate.url);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(candidate.url, {
          headers: {
            'User-Agent': params.userAgent,
            Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
          },
          redirect: 'follow',
          signal: controller.signal,
        });
        if (!res.ok) {
          failed++;
          continue;
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!contentType.startsWith('image/') || contentType.includes('svg')) {
          continue;
        }
        const contentLength = Number(res.headers.get('content-length') || 0);
        if (contentLength > MAX_IMAGE_BYTES) {
          continue;
        }
        const arrayBuf = await res.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);
        const processed = await processAndStoreImageBuffer({
          db: params.db,
          imageDir: params.imageDir,
          storeId: params.storeId,
          candidate,
          buffer,
          attribution: new URL(candidate.sourcePageUrl).hostname,
        });
        if (processed) collected++;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      failed++;
    }
  }

  return { collected, failed };
}

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length) {
    const current = stack.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) total += fs.statSync(full).size;
    }
  }
  return total;
}
