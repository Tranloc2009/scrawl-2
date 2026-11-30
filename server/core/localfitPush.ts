import sharp from 'sharp';
import type { ScoutDatabase } from '../db/database';
import { resolveConfinedPath } from '../security/ssrf';

export function getLocalfitDestination() {
  const key = process.env.LOCALFIT_SCOUT_IMPORT_KEY?.trim();
  try {
    const url = new URL(process.env.LOCALFIT_SCOUT_URL || '');
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!key || key.length < 24 || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return null;
    return { url, key };
  } catch {
    return null;
  }
}

export async function readDraftPhotos(db: ScoutDatabase, imageDir: string, storeId: string) {
  const rows = db.prepare(`SELECT local_storage_path, alt_text, source_page_url, attribution FROM store_images
    WHERE store_id = ? AND rights_status = 'permitted' AND is_broken = 0 AND is_duplicate = 0
    ORDER BY is_cover DESC, collected_at DESC, image_id LIMIT 4`).all(storeId) as Array<{
      local_storage_path: string; alt_text: string | null; source_page_url: string; attribution: string | null;
    }>;
  const photos = [];
  for (const row of rows) {
    const file = resolveConfinedPath(imageDir, row.local_storage_path);
    const data = await sharp(file, { limitInputPixels: 40_000_000 })
      .resize(900, 900, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 68 }).toBuffer();
    if (data.length > 480_000) throw new Error('Ảnh vượt giới hạn kích thước gửi.');
    photos.push({ content: data.toString('base64'), source: row.source_page_url,
      alt: row.alt_text?.slice(0, 180), attribution: row.attribution?.slice(0, 180) });
  }
  return photos;
}

export async function pushLocalfitDraft(connection: NonNullable<ReturnType<typeof getLocalfitDestination>>, draft: object) {
  const response = await fetch(new URL('/api/scout/drafts', connection.url), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: 'Bearer ' + connection.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  });
  const result = await response.json();
  if (!response.ok) {
    return { ok: false as const, code: response.status === 400 ? 422 : 502,
      error: response.status === 400 && typeof result.error === 'string' ? result.error : 'LOCALFIT từ chối yêu cầu. Kiểm tra địa chỉ và khóa gửi.' };
  }
  if (typeof result.id !== 'string' || !['draft', 'published'].includes(result.status)) {
    throw new Error('Invalid LOCALFIT response');
  }
  return { ok: true as const, id: result.id as string, status: result.status as 'draft' | 'published',
    reviewUrl: new URL('/admin/shops#scout-drafts', connection.url).href };
}
