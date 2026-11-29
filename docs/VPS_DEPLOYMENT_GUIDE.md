# Localfit Scout Engine — 24/7 VPS Deployment Guide

## 1. Prerequisites
- Linux VPS (Ubuntu 22.04/24.04 LTS, 2+ vCPU, 2GB+ RAM, 20GB+ SSD)
- Docker Engine & Docker Compose plugin
- Domain pointed to the VPS (e.g., `scout.localfit.vn`)
- TLS certificate via Certbot (`certbot certonly --standalone -d scout.localfit.vn`)

## 2. Environment Configuration
Copy `.env.example` to `.env` and configure production settings:
- Set `SCOUT_ADMIN_EMAIL` and `SCOUT_ADMIN_PASSCODE` (or leave blank and claim admin access on first visit).
- Optionally configure `BRAVE_SEARCH_API_KEY` or `SERPER_API_KEY`. Without search API keys, Scout runs fully using OpenStreetMap Overpass API, Nominatim geocoding, and official Seed URLs.
- Keep `SCOUT_ENABLE_PLAYWRIGHT_FALLBACK=false` on small VPS instances (<= 2GB RAM) to conserve memory; enable only when selectively needed for JS-rendered storefronts.

## 3. Launch 24/7 Stack
```bash
docker compose up -d --build
```

## 4. Health Checks & Restart Recovery
- Health endpoint: `GET /api/health`
- Persistent volume `scout_data` stores `/data/scout.db` (SQLite WAL), `/data/images` (Sharp thumbnails/previews/originals), `/data/backups`, and `/data/exports`.
- On container or VPS restart, `ScoutWorkerEngine.recoverInterruptedJobs()` automatically requeues any `running` jobs without creating duplicate jobs.
