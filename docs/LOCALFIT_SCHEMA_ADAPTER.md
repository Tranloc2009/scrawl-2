# Localfit Export Adapter & Schema Alignment

Inspected read-only against `https://github.com/Tranloc2009/fashion-map`:
- `src/types/domain.ts` (`Shop`, `ShopCategorySlug`, `ShopPhoto`, `OpeningHour`, `PriceTier`)
- `supabase/migrations/202611280001_initial_schema.sql` (`public.shops`, `public.shop_photos`, `public.shop_sources`)
- `src/lib/validators.ts` (`shopSubmissionSchema`)

## Direct Field Mapping (`localfit-stores.json`)
| Scout Field | Localfit `Shop` Field | Notes |
| --- | --- | --- |
| `id`, `slug`, `name` | `id`, `slug`, `name` | Validated min 2 chars, max 120 chars |
| `primary_category` | `categorySlug`, `categoryName` | Mapped deterministically into Localfit's 6 enum slugs (`vintage`, `thrift`, `secondhand`, `streetwear`, `local-brand`, `avant-garde`) |
| `style_tags_json` | `styleSlugs` | Array of normalized style slugs |
| `district`, `city`, `full_address` | `areaSlug`, `district`, `city`, `address` | Address validated >= 6 chars |
| `latitude`, `longitude` | `lat`, `lng` | Exported strictly when verified/finite (compatible with PostGIS `POINT 4326`) |
| `website` | `websiteUrl` | Validated `http:`/`https:` |
| `store_social_links (instagram)` | `instagramHandle` | Handle stripped of `@` |
| `store_contact_methods (phone)` | `phone` | Normalized E.164 |
| `store_images` (non-restricted) | `photos[]` | Exported alongside `images/` folder + `localfit-images.json` |

## Lossless Extended Metadata (`localfit-extended-metadata.json`)
Fields collected by Scout that are not yet columns in Localfit's `public.shops` table are preserved losslessly rather than discarded:
- Multi-branch `store_locations` + `coordinate_precision` + `google_maps_url` + `osm_url`
- Multi-platform social accounts (`facebook`, `tiktok`, `zalo`, `whatsapp`, `youtube`, `pinterest`, `threads`)
- Categorized business contacts (`sales_hotline`, `customer_support`, `whatsapp`, `zalo`, `business_email`)
- Official shopping channels (`shopee`, `lazada`, `tiktok_shop`, `online_ordering`)
- Source provenance, classification rule evidence, image SHA-256/dHash/rights metadata, and separated Scout scores.
