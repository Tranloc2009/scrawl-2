import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { classifyFashionStore, computeStoreScores } from './classifier';
import { extractPageIntelligence, normalizePhoneNumber, classifyImageType } from './extractors';
import { isAccessPage, isStoreDescription } from './branchDiscovery';
import {
  evaluateDuplicatePair,
  mergeDuplicateStores,
  normalizeStoreName,
  haversineMeters,
} from './dedup';
import { validateStoreRecord } from './validation';
import { expandDiscoveryQueries } from './keywordExpander';
import {
  processAndStoreImageBuffer,
  computePerceptualDHash,
  hammingDistanceHex,
} from './imagePipeline';
import {
  buildLocalfitExportBundle,
  exportBundleToCsv,
  exportBundleToZipBuffer,
  mapToLocalfitCategory,
  localfitShopSchema,
} from './localfitExport';
import {
  initDatabase,
  createDatabaseBackup,
  verifyBackupIntegrity,
} from '../db/database';
import { validateExternalUrlSyntax, isPrivateOrReservedIp, resolveConfinedPath } from '../security/ssrf';

test('Classifier deterministically assigns multiple categories, style tags, and evidence rules', () => {
  const result = classifyFashionStore({
    name: 'Khu 14 Vintage & Workwear Archive',
    description: 'Japanese selvedge denim, retro 90s thrift jackets, and minimalist linen staples.',
  });

  assert.equal(result.primaryCategory, 'vintage-stores');
  assert.ok(result.categories.some((c) => c.slug === 'vintage-stores'));
  assert.ok(result.categories.some((c) => c.slug === 'japanese-fashion-stores'));
  assert.ok(result.styleTags.includes('workwear'));
  assert.ok(result.styleTags.includes('archive'));
  assert.ok(result.evidence.length >= 2);
});

test('Completeness & separated scoring distinguish data quality, discovery, and verification confidence', () => {
  const score = computeStoreScores({
    name: 'Atelier Example',
    description: 'Independent cut-and-sew fashion atelier in District 1.',
    fullAddress: '14 Ton That Dam, District 1',
    city: 'Ho Chi Minh City',
    country: 'Vietnam',
    latitude: 10.7708,
    longitude: 106.7034,
    coordinatePrecision: 'exact_storefront',
    openingHoursCount: 1,
    phoneCount: 1,
    emailCount: 1,
    socialCount: 2,
    shoppingChannelCount: 2,
    website: 'https://atelier-example.vn',
    imageCount: 3,
    hasCoverImage: true,
    categoryCount: 2,
    topCategoryConfidence: 88,
    sourceReliabilityAvg: 90,
    hasVerifiedLocation: true,
    hasIndependentSignals: true,
    websiteReachable: true,
  });

  assert.equal(score.completeness.location, 100);
  assert.equal(score.completeness.contact, 100);
  assert.equal(score.completeness.image, 100);
  assert.ok(score.dataQualityScore >= 85);
  assert.ok(score.verificationConfidence >= 80);
});

test('HTML extractor parses JSON-LD, Open Graph, social profiles, E.164 phone, Shopee channel, and images', () => {
  const sampleHtml = `
    <!doctype html>
    <html>
      <head>
        <title>Saigon Archive Boutique</title>
        <link rel="canonical" href="https://saigonarchive.vn/" />
        <meta property="og:site_name" content="Saigon Archive" />
        <meta property="og:description" content="Curated vintage streetwear and Japanese selvedge boutique in Ho Chi Minh City." />
        <meta property="og:image" content="https://saigonarchive.vn/images/storefront-main.jpg" />
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "ClothingStore",
          "name": "Saigon Archive Flagship",
          "telephone": "+84 28 3821 0414",
          "email": "hello@saigonarchive.vn",
          "priceRange": "$$",
          "openingHours": "Mo-Su 10:00-21:00",
          "sameAs": [
            "https://instagram.com/saigonarchive",
            "https://www.tiktok.com/@saigonarchive"
          ],
          "address": {
            "@type": "PostalAddress",
            "streetAddress": "42 Ly Tu Trong, Ben Nghe",
            "addressLocality": "Ho Chi Minh City",
            "addressCountry": "Vietnam"
          },
          "geo": {
            "@type": "GeoCoordinates",
            "latitude": 10.7771,
            "longitude": 106.7016
          }
        }
        </script>
      </head>
      <body>
        <nav>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/locations">Stores</a>
          <a href="/collections">Collections</a>
        </nav>
        <main>
          <img src="/images/interior-racks.jpg" alt="Boutique interior stainless steel racks" width="800" height="600" />
          <a href="https://shopee.vn/saigonarchive">Shopee Official</a>
          <a href="https://zalo.me/0909123456">Zalo Official</a>
          <a href="https://facebook.com/saigonarchive.vn">Facebook</a>
        </main>
      </body>
    </html>
  `;

  const extracted = extractPageIntelligence(sampleHtml, 'https://saigonarchive.vn/', 'Vietnam');
  assert.equal(extracted.canonicalUrl, 'https://saigonarchive.vn/');
  assert.equal(extracted.locations.length, 1);
  assert.equal(extracted.locations[0].latitude, 10.7771);
  assert.equal(extracted.locations[0].coordinatePrecision, 'exact_storefront');
  assert.ok(extracted.socialLinks.some((s) => s.platform === 'instagram' && s.handle === 'saigonarchive'));
  assert.ok(extracted.socialLinks.some((s) => s.platform === 'tiktok'));
  assert.ok(extracted.socialLinks.some((s) => s.platform === 'zalo'));
  assert.ok(extracted.contacts.some((c) => c.contactType === 'store_phone' && c.normalizedValue === '+842838210414'));
  assert.ok(extracted.contacts.some((c) => c.contactType === 'business_email' && c.normalizedValue === 'hello@saigonarchive.vn'));
  assert.ok(extracted.shoppingChannels.some((ch) => ch.channelType === 'shopee'));
  assert.ok(extracted.images.some((img) => img.imageType === 'storefront'));
  assert.ok(extracted.images.some((img) => img.imageType === 'interior'));
  assert.ok(extracted.subpages.some((p) => p.pageType === 'about'));
  assert.ok(extracted.subpages.some((p) => p.pageType === 'locations'));
});

test('Vietnamese branch links are prioritized and paired with the correct numbered map', () => {
  const html = `<a href="/collections/new">Sản phẩm</a><a href="/branches/nguyen-trai">Chi nhánh</a>
    <div class="branch-grid">
      <div class="details">
        <div class="panel panel--1"><p class="panel-name">Nguyễn Trãi</p><p setting-id="s1_address">139E Nguyễn Trãi, Bến Thành, Hồ Chí Minh</p></div>
        <div class="panel panel--2"><p class="panel-name">Cần Thơ</p><p setting-id="s2_address">45 Mậu Thân, Ninh Kiều, Cần Thơ</p></div>
      </div>
      <div class="map map--2"><iframe data-src="https://www.google.com/maps?q=10.029,105.774"></iframe></div>
      <div class="map map--1"><iframe data-src="https://www.google.com/maps/embed?pb=!2d106.689!3d10.768"></iframe></div>
    </div>`;
  const result = extractPageIntelligence(html, 'https://shop.example/', 'VN');
  assert.equal(result.subpages[0].pageType, 'locations');
  assert.deepEqual(result.locations.map((location) => [location.branchName, location.latitude, location.coordinatePrecision, location.city]), [
    ['Nguyễn Trãi', 10.768, 'approximate_area', 'Ho Chi Minh City'],
    ['Cần Thơ', 10.029, 'exact_storefront', 'Cần Thơ'],
  ]);
  assert.equal(isAccessPage('<title>Access denied</title>'), true);
  assert.equal(isAccessPage('<title>Thời trang Levents</title>'), false);
  assert.equal(isStoreDescription('Trang giới thiệu giúp khách hàng hiểu rõ hơn về cửa hàng của bạn.'), false);
  assert.equal(isStoreDescription('Cửa hàng thời trang đường phố tại TP.HCM.'), true);
});

test('Phone normalization and image type rules behave deterministically', () => {
  const vn = normalizePhoneNumber('028 3821 0414', 'VN');
  assert.equal(vn?.e164, '+842838210414');
  assert.equal(classifyImageType({ url: 'https://shop.com/assets/logo.png' }), 'logo');
  assert.equal(classifyImageType({ url: 'https://shop.com/img/lookbook-fw26.jpg' }), 'collection');
});

test('SSRF and path confinement guards block internal IPs and directory traversal', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.5'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.throws(() => validateExternalUrlSyntax('http://localhost:3000/admin'));
  assert.throws(() => validateExternalUrlSyntax('file:///etc/passwd'));
  assert.throws(() => resolveConfinedPath('/tmp/scout-images', '../../etc/passwd'));
});

test('Duplicate detector scores multi-signal matches and Haversine distance accurately', () => {
  const dist = haversineMeters(10.7771, 106.7016, 10.7772, 106.7017);
  assert.ok(dist < 20);

  const match = evaluateDuplicatePair(
    {
      id: 'a',
      name: 'Khu 14 Vintage Store',
      normalizedName: normalizeStoreName('Khu 14 Vintage Store'),
      websiteDomain: 'khu14.vn',
      fullAddress: '14 Ton That Dam, District 1, Ho Chi Minh City',
      latitude: 10.7708,
      longitude: 106.7034,
      phones: ['+842838210414'],
      socialUrls: ['https://instagram.com/khu14'],
    },
    {
      id: 'b',
      name: 'Khu 14 Vintage Official',
      normalizedName: normalizeStoreName('Khu 14 Vintage Official'),
      websiteDomain: 'khu14.vn',
      fullAddress: '14 Ton That Dam, D1, HCMC',
      latitude: 10.77085,
      longitude: 106.70342,
      phones: ['+842838210414'],
      socialUrls: ['https://instagram.com/khu14'],
    }
  );
  assert.ok(match.similarityScore >= 85);
  assert.ok(match.reasons.length >= 3);
});

test('Validation engine never auto-verifies solely on HTTP 200 and flags incomplete records', () => {
  const report = validateStoreRecord({
    name: 'Test Boutique',
    website: 'https://testboutique.example',
    websiteHttpStatus: 200,
    fullAddress: null,
    latitude: null,
    longitude: null,
    hasLocationEvidence: false,
    sourceCount: 1,
    maxSourceReliability: 80,
  });

  assert.equal(report.overallPassed, false);
  assert.equal(report.recommendedStatus, 'incomplete');

  const completeReport = validateStoreRecord({
    name: 'Complete Boutique',
    website: 'https://complete.example',
    websiteHttpStatus: 200,
    fullAddress: '42 Ly Tu Trong, District 1',
    city: 'Ho Chi Minh City',
    country: 'Vietnam',
    latitude: 10.7771,
    longitude: 106.7016,
    coordinatePrecision: 'exact_storefront',
    hasLocationEvidence: true,
    sourceCount: 2,
    maxSourceReliability: 90,
    imageCount: 2,
    topCategoryConfidence: 85,
  });
  assert.equal(completeReport.overallPassed, true);
  assert.equal(completeReport.recommendedStatus, 'pending'); // Human approval still required
});

test('Multilingual Unicode keyword expander respects budget and local terminology', () => {
  const queries = expandDiscoveryQueries({
    country: 'Vietnam',
    city: 'Ho Chi Minh City',
    neighborhoods: ['District 1', 'Thao Dien'],
    categories: ['vintage-stores', 'thrift-stores'],
    customKeywords: ['archive denim'],
    maxBudget: 12,
  });

  assert.equal(queries.length, 12);
  assert.ok(queries.some((q) => q.language === 'vi'));
  assert.ok(queries.some((q) => q.queryText.includes('District 1')));
});

test('SQLite DB, Sharp image pipeline, safe duplicate merge, Localfit export adapter, and backup/restore verify end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-test-'));
  const dbPath = path.join(tmpDir, 'scout.db');
  const imageDir = path.join(tmpDir, 'images');
  const backupDir = path.join(tmpDir, 'backups');

  const db = initDatabase(dbPath);
  try {
    // Insert two stores to test merge + image processing + Localfit export
    db.prepare(
      `INSERT INTO stores (
        id, slug, name, normalized_name, description, primary_category,
        website, website_domain, country, city, district, full_address,
        latitude, longitude, coordinate_precision, verification_status
      ) VALUES (
        'str_1', 'saigon-vintage-1', 'Saigon Vintage Archive', 'saigon vintage archive',
        'Curated Japanese denim and vintage workwear boutique.', 'vintage-stores',
        'https://saigonvintage.vn', 'saigonvintage.vn', 'Vietnam', 'Ho Chi Minh City', 'District 1',
        '14 Ton That Dam, Ben Nghe, District 1', 10.7708, 106.7034, 'exact_storefront', 'verified'
      )`
    ).run();

    db.prepare(
      `INSERT INTO stores (
        id, slug, name, normalized_name, website, website_domain, verification_status
      ) VALUES (
        'str_2', 'saigon-vintage-dup', 'Saigon Vintage', 'saigon vintage',
        'https://saigonvintage.vn', 'saigonvintage.vn', 'pending'
      )`
    ).run();

    db.prepare(
      `INSERT INTO store_sources (id, store_id, source_type, source_name, source_url, reliability_score)
       VALUES ('src_2', 'str_2', 'osm_overpass', 'OpenStreetMap', 'https://www.openstreetmap.org/node/123', 84)`
    ).run();

    // Test safe merge preserves source from str_2 into str_1
    mergeDuplicateStores(db, { primaryStoreId: 'str_1', duplicateStoreId: 'str_2', actorEmail: 'test@localfit.vn' });
    const mergedSources = db.prepare('SELECT COUNT(*) as c FROM store_sources WHERE store_id = ?').get('str_1') as { c: number };
    assert.equal(mergedSources.c, 1);

    // Test Sharp image processing, thumbnail/preview creation, SHA-256 & perceptual dHash
    const pngBuf = await sharp({
      create: { width: 640, height: 480, channels: 3, background: { r: 74, g: 93, b: 78 } },
    })
      .png()
      .toBuffer();

    const hash1 = await computePerceptualDHash(pngBuf);
    assert.equal(hash1.length, 16);
    assert.equal(hammingDistanceHex(hash1, hash1), 0);

    const processed = await processAndStoreImageBuffer({
      db,
      imageDir,
      storeId: 'str_1',
      candidate: {
        url: 'https://saigonvintage.vn/images/storefront.png',
        sourcePageUrl: 'https://saigonvintage.vn/',
        altText: 'Storefront view',
        caption: null,
        imageType: 'storefront',
        sourceKind: 'og_image',
        priority: 95,
      },
      buffer: pngBuf,
    });

    assert.ok(processed);
    assert.equal(processed.width, 640);
    assert.ok(fs.existsSync(path.join(imageDir, processed.localStoragePath)));
    assert.ok(fs.existsSync(path.join(imageDir, processed.thumbnailPath)));

    // Test Localfit Export Adapter against exact Localfit Shop schema
    assert.equal(mapToLocalfitCategory('vintage-stores').categorySlug, 'vintage');
    const bundle = buildLocalfitExportBundle(db, { approvedOnly: true, dryRun: true });
    assert.equal(bundle.valid, true);
    assert.equal(bundle.stores.length, 1);
    assert.equal(bundle.images.length, 1);
    assert.ok(localfitShopSchema.safeParse(bundle.stores[0]).success);

    const csv = exportBundleToCsv(bundle);
    assert.ok(csv.includes('Saigon Vintage Archive'));

    const zipBuf = await exportBundleToZipBuffer(db, imageDir, bundle);
    assert.ok(zipBuf.length > 500);

    // Test SQLite online backup & integrity verification
    const bkp = await createDatabaseBackup(db, backupDir);
    const check = verifyBackupIntegrity(backupDir, bkp.filename);
    assert.equal(check.valid, true);
    assert.equal(check.storeCount, 2);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
