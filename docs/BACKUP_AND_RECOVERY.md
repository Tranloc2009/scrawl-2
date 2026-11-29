# Backup & Recovery Guide

## 1. Storage Layout
- **SQLite Database (WAL mode)**: `data/scout.db` (plus `-wal` and `-shm`)
- **Processed Store Images**: `data/images/<store_id>/` (stored on filesystem outside SQLite)
- **Automated Backups**: `data/backups/scout-backup-<timestamp>.db`

## 2. Creating Consistent Online Backups
- **Automatic**: The built-in scheduler creates a consistent online SQLite backup via `better-sqlite3`'s native `.backup()` API every `SCOUT_BACKUP_INTERVAL_HOURS` hours (default 24h).
- **Manual via Dashboard**: Open **System Monitor -> Create SQLite Backup**, then click **Verify Integrity** to run `PRAGMA integrity_check`.
- **Manual via API**: `POST /api/system/backup` (requires admin/reviewer Bearer token).

## 3. Recovery Procedure
1. Stop the Scout server cleanly (`docker compose stop scout-engine`).
2. Verify the target backup file integrity (`sqlite3 data/backups/<file>.db "PRAGMA integrity_check;"`).
3. Archive the corrupted DB and remove stale `-wal`/`-shm` files.
4. Copy the verified backup into `data/scout.db`.
5. Sync `data/images` from your off-host volume snapshot (e.g., `rsync` or S3 backup).
6. Start the server (`docker compose start scout-engine`). Any interrupted queue jobs recover automatically.
