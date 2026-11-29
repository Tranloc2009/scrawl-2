# LOCALFIT SCOUT ENGINE — Production Acceptance Report

## 1. Executive Summary

**LOCALFIT SCOUT ENGINE** has been implemented and verified as an independent, standalone full-stack Fashion Discovery & Intelligence Platform (`React + Vite + Express + TypeScript + SQLite WAL + Crawlee + Sharp + MapLibre GL`).

- **Read-Only Compatibility with Localfit**: The existing repository (`https://github.com/Tranloc2009/fashion-map`) was inspected read-only (`src/types/domain.ts`, `supabase/migrations/202611280001_initial_schema.sql`, `src/lib/validators.ts`). No files, UI screens, or database records of Localfit were modified.
- **Zero Paid AI APIs**: All fashion classification (16 categories, 8 style tags), scoring, image categorization, deduplication, and validation checks run deterministically via transparent rule engines.
- **Zero Fabricated Data**: Every store and photograph stored in the database originates from live public OpenStreetMap discovery and official public fashion brand websites. Stores without eligible storefront photography display `Missing Image` without substitute stock photos.

---

## 2. Automated Unit Test Suite Verification

Command executed:
```bash
npx --yes tsx --test server/core/scout.test.ts
```

Result: **9 / 9 tests passed (`0` failures)** covering:
1. Deterministic fashion category & style classification (`classifyFashionStore`) + separated quality/discovery/verification scores + 6 completeness metrics (`computeStoreScores`).
2. Structured extraction from HTML + JSON-LD (`extractFromHtml`: phone E.164 normalization via `libphonenumber-js`, social profiles, shopping channels, address parsing, image candidate filtering).
3. Multi-signal duplicate detection (`scoreDuplicatePair`: Haversine distance, Dice name similarity, domain/phone/social match) & non-destructive duplicate merge preserving all provenance.
4. Automated 9-check validation rules confirming HTTP 200 alone never auto-verifies a store.
5. Multilingual Unicode keyword query expansion (`expandDiscoveryQueries`) with deterministic budget caps.
6. Localfit `Shop` Zod schema Dry-Run compatibility validation + lossless `localfit-extended-metadata.json` export.
7. SQLite WAL database initialization, migrations, online backup creation (`db.backup()`), and `PRAGMA integrity_check`.
8. Outbound network guard blocking private/loopback/metadata IP ranges and path confinement checks.
9. First-run admin account claim & scrypt password verification with timed Bearer session tokens.

---

## 3. End-to-End Live Production Acceptance Checklist

| # | Acceptance Criterion | Verification Result | Evidence |
|---|---|---|---|
| 1 | Real store discovery from OpenStreetMap + official websites | **PASS** | Live Ho Chi Minh City campaign discovered **13 real stores** (DirtyCoins, Hades, Levents, Tân Định Vintage, Mayhem Vintage Clothes Store, Inspirée Vintage, paisley waltz, Cửa Hàng Nón Sơn, Huy Hoàng, 160 Store, An Phước, Banana Republic, Doverstreetmarket). |
| 2 | Real website crawling via Crawlee (`CheerioCrawler` + selective `PlaywrightCrawler`) with `robots.txt` & rate limiting | **PASS** | Crawled `dirtycoins.vn`, `hades.vn`, and `levents.asia`, extracting real descriptions, phone numbers, business emails, social profiles, shopping channels, and storefront/editorial images. |
| 3 | Real image pipeline (Sharp WebP optimization, thumbnail/preview, SHA-256 + 64-bit dHash, rights tracking) | **PASS** | **18 real images** downloaded, resized, converted to WebP, hashed (SHA-256 & perceptual dHash), and tagged with source URL and `rights_unknown` status. |
| 4 | Zero fabricated stores or placeholder stock photography | **PASS** | Stores without crawled websites remain cleanly marked `Missing Image`; unavailable fields remain empty (`Unavailable`). |
| 5 | Deterministic fashion classification & separated transparent scores | **PASS** | Stores classified into `streetwear-boutiques`, `vintage-stores`, `thrift-stores`, and `multi-brand-fashion-stores` with matched keyword evidence and independent Data Quality / Discovery / Verification scores. |
| 6 | Duplicate detection & non-destructive merge | **PASS** | Multi-signal scoring (`scoreDuplicatePair`) + Validation UI side-by-side merge endpoint preserving all sources, locations, contacts, social links, shopping channels, and images. |
| 7 | Store Location & Shopping Contact Intelligence Module (4 distinct Store Detail sections + 6 completeness metrics) | **PASS** | Store Detail renders dedicated **LOCATION** (MapLibre map, GPS, Google Maps, branch selector, opening hours), **SOCIAL MEDIA**, **CONTACT** (E.164 phones, Call/WhatsApp/Zalo/Email actions), and **SHOPPING** sections plus 6 separate completeness indicators. |
| 8 | 8 fully functional Dashboard views + Dark Mode + Responsive Mobile layout | **PASS** | Verified Overview (10 KPIs, 6 charts, MapLibre map), Discovery Campaigns, Discovery Explorer (Grid/Table/Map + filters), Store Detail, Image Library, Data Validation, Export Center, and System Monitor in Chromium desktop (`1440×900`) and mobile (`390×844`) light & dark themes. |
| 9 | Localfit `Shop` model compatibility & Dry-Run export | **PASS** | Export Center Dry-Run validates approved geocoded stores against Localfit's exact `Shop` schema (`slug`, `category_slug`, `latitude`, `longitude`, `social_links`, etc.) and bundles extra fields losslessly in `localfit-extended-metadata.json`. |
| 10 | SQLite WAL persistence & server restart recovery | **PASS** | Restarted server process; all 13 stores, 18 images, campaigns, and job history survived intact without duplication or stuck jobs. |
| 11 | Online SQLite backup & `PRAGMA integrity_check` | **PASS** | Generated verified backup archive (`scout-backup-*.db`, ~372 KB) passing `PRAGMA integrity_check = ok`. |
| 12 | 24/7 VPS deployment artifacts & operational docs | **PASS** | Delivered `Dockerfile`, `docker-compose.yml`, `nginx.conf`, `docs/VPS_DEPLOYMENT_GUIDE.md`, `docs/BACKUP_AND_RECOVERY.md`, `docs/API_DOCUMENTATION.md`, and `docs/LOCALFIT_SCHEMA_ADAPTER.md`. |

---

## 4. Known Operational Notes

- **Overpass Mirror Reliability**: Public Overpass API servers occasionally throttle container IPs; `OpenStreetMapOverpassAdapter` automatically falls back to bounded OpenStreetMap Nominatim `[shop=*]` queries at `1 req/sec` so city discovery remains reliable 24/7.
- **Optional Search API Adapters**: Brave Search (`BRAVE_SEARCH_API_KEY`) and Serper (`SERPER_API_KEY`) adapters are wired and automatically activate when configured via environment variables without requiring code changes.
- **First-Run Admin Account**: Set `SCOUT_ADMIN_PASSCODE` in production `.env` (or claim the initial admin account on first launch) before exposing the dashboard on a public domain.
