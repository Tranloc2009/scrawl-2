# Localfit Scout Engine — REST API Documentation

All endpoints under `/api/*` (except `/api/health` and `/api/auth/*`) require `Authorization: Bearer <token>`.

## Authentication
- `GET /api/auth/status` — Check first-run setup requirement and session state.
- `POST /api/auth/claim` — One-time first-run administrator registration (`{ email, displayName, password }`).
- `POST /api/auth/login` — Operator sign-in (`{ email, password }`).
- `POST /api/auth/logout` — Revoke active session token.

## Overview & Analytics
- `GET /api/overview` — Returns 10 KPIs, crawl/verification rates, 6 chart datasets, and geocoded map pins.

## Discovery Campaigns
- `GET /api/campaigns` — List campaigns with live discovered/extracted/duplicate/failed/awaiting/approved counts.
- `POST /api/campaigns` — Create campaign and optionally launch discovery immediately.
- `PATCH /api/campaigns/:id` — Toggle `enabled` or update `scheduleIntervalMinutes`.
- `POST /api/campaigns/:id/action` — Execute `run`, `pause`, `resume`, `stop`, or `restart`.
- `DELETE /api/campaigns/:id` — Delete campaign.

## Stores & Direct Crawl
- `GET /api/stores` — Filter stores (`country`, `city`, `category`, `style`, `status`, `dateFrom`, `search`, `campaignId`).
- `POST /api/stores/crawl-url` — Directly crawl a real public store website URL (`{ url, name?, country?, city? }`).
- `GET /api/stores/:id` — Complete store profile including locations, social links, contacts, shopping channels, images, sources, field evidence, and validation checks.
- `PATCH /api/stores/:id` — Edit store metadata, verify location, approve/reject status, or set cover image.
- `POST /api/stores/:id/recrawl` — Requeue website crawl & image collection for a store.

## Image Library
- `GET /api/images` — List images with filters (`storeId`, `imageType`, `rightsStatus`, `duplicatesOnly`, `brokenOnly`).
- `PATCH /api/images/:imageId` — Set store cover, update rights status, or reclassify image type.
- `DELETE /api/images/:imageId` — Remove image record and delete processed disk files.

## Duplicates & Merge
- `GET /api/duplicates` — List pending side-by-side duplicate candidates.
- `POST /api/duplicates/merge` — Safely merge duplicate store into primary store while preserving all sources and evidence.
- `POST /api/duplicates/:id/dismiss` — Mark candidate pair as distinct stores.

## Localfit Export Center
- `POST /api/export/preview` — Dry-Run validation against exact Localfit `Shop` schema + JSON preview.
- `POST /api/export/download` — Export verified stores as `json`, `csv`, or `zip` (`localfit-stores.json`, `localfit-images.json`, `localfit-extended-metadata.json`, `export-manifest.json`, `images/`).
- `GET /api/export/history` — Recent export jobs.

## System Monitor & Backup
- `GET /api/system/monitor` — Server/worker/scheduler status, SQLite DB & image storage sizes, queue length, RPM, logs, adapters, and backups.
- `POST /api/system/backup` — Trigger consistent online SQLite backup.
- `POST /api/system/backup/verify` — Run `PRAGMA integrity_check` on a backup file.
