export type ViewKey =
  | 'overview'
  | 'campaigns'
  | 'explorer'
  | 'store_detail'
  | 'images'
  | 'validation'
  | 'export'
  | 'monitor';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'reviewer' | 'viewer';
}

export interface AuthStatus {
  setupRequired: boolean;
  envOverrideActive: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export interface OverviewResponse {
  kpis: {
    totalStores: number;
    verifiedStores: number;
    pendingReview: number;
    rejectedStores: number;
    totalImages: number;
    successfulJobs: number;
    failedJobs: number;
    discoveredToday: number;
    countriesCovered: number;
    citiesCovered: number;
  };
  rates: {
    crawlSuccessRate: number;
    verificationRate: number;
  };
  charts: {
    discoveryGrowth: Array<{ day: string; count: number }>;
    storesByCountry: Array<{ country: string; count: number }>;
    storesByCategory: Array<{ category: string; count: number }>;
    imageByType: Array<{ type: string; count: number }>;
    imageStats: {
      total: number;
      valid: number;
      duplicates: number;
      permitted: number;
    };
  };
  mapPins: MapStorePin[];
}

export interface MapStorePin {
  id: string;
  name: string;
  primary_category: string | null;
  city: string | null;
  country: string | null;
  latitude: number;
  longitude: number;
  coordinate_precision: string;
  verification_status: string;
  discovery_score: number;
}

export interface CampaignRecord {
  id: string;
  name: string;
  country: string;
  city: string;
  neighborhoods: string[];
  keywords: string[];
  categories: string[];
  seedUrls: string[];
  max_pages: number;
  crawl_depth: number;
  max_requests: number;
  schedule_interval_minutes: number;
  enabled: boolean;
  status: 'idle' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed';
  discovered_count: number;
  extracted_count: number;
  duplicate_count: number;
  failed_count: number;
  awaiting_verification: number;
  approved_count: number;
  active_jobs: number;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
}

export interface StoreListItem {
  id: string;
  campaign_id: string | null;
  slug: string;
  name: string;
  description: string | null;
  primary_category: string | null;
  styleTags: string[];
  website: string | null;
  website_domain: string | null;
  country: string | null;
  city: string | null;
  district: string | null;
  full_address: string | null;
  latitude: number | null;
  longitude: number | null;
  coordinate_precision: string;
  verification_status: 'pending' | 'verified' | 'rejected' | 'needs_correction' | 'duplicate' | 'incomplete';
  data_quality_score: number;
  discovery_score: number;
  verification_confidence: number;
  completeness_overall: number;
  completeness_location: number;
  completeness_contact: number;
  completeness_social: number;
  completeness_shopping: number;
  completeness_image: number;
  image_status: 'has_images' | 'missing_image';
  image_count: number;
  coverUrl: string | null;
  socialLinks: Array<{ platform: string; url: string; handle: string | null }>;
  discovered_at: string;
  updated_at: string;
}

export interface StoreLocationRecord {
  location_id: string;
  store_id: string;
  branch_name: string | null;
  address: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  ward: string | null;
  latitude: number | null;
  longitude: number | null;
  maps_url: string | null;
  osm_url: string | null;
  location_type: string;
  coordinate_precision: 'exact_storefront' | 'approximate_area' | 'none';
  opening_hours: string | null;
  verification_status: string;
  confidence_level: number;
  source_url: string | null;
  collected_at: string;
  last_verified_at: string | null;
}

export interface StoreSocialRecord {
  id: string;
  store_id: string;
  platform: string;
  handle: string | null;
  url: string;
  source_url: string | null;
  verification_status: string;
  confidence_level: number;
  collected_at: string;
}

export interface StoreContactRecord {
  id: string;
  store_id: string;
  contact_type: string;
  raw_value: string;
  normalized_value: string;
  country_code: string | null;
  source_url: string | null;
  verification_status: string;
  confidence_level: number;
  collected_at: string;
}

export interface StoreShoppingChannelRecord {
  id: string;
  store_id: string;
  channel_type: string;
  channel_name: string;
  url: string;
  source_url: string | null;
  verification_status: string;
  confidence_level: number;
  collected_at: string;
}

export interface StoreImageRecord {
  image_id: string;
  store_id: string;
  store_name?: string;
  store_city?: string;
  original_url: string;
  source_page_url: string;
  local_storage_path: string;
  image_type: string;
  width: number;
  height: number;
  file_size: number;
  format: string;
  sha256: string;
  perceptual_hash: string;
  alt_text: string | null;
  attribution: string | null;
  rights_status: 'permitted' | 'internal_review_only' | 'rights_unknown' | 'restricted';
  is_cover: number;
  is_broken: number;
  is_duplicate: number;
  duplicate_of_image_id: string | null;
  collected_at: string;
  url: string;
  previewUrl: string;
  thumbnailUrl: string;
}

export interface StoreDetailResponse {
  crawlJob: { status: string } | null;
  store: StoreListItem & {
    tagline: string | null;
    province: string | null;
    ward: string | null;
    google_maps_url: string | null;
    osm_url: string | null;
    opening_hours_raw: string | null;
    price_range: string | null;
    price_tier: string | null;
    has_physical_store: number;
    is_online_only: number;
    online_shopping_available: number;
    delivery_info: string | null;
    brandsCarried: string[];
    services: string[];
    characteristics: string[];
    classificationEvidence: Array<{ ruleId: string; category: string; keywords: string[] }>;
    last_verified_at: string | null;
  };
  categories: Array<{
    id: string;
    category_slug: string;
    category_name: string;
    confidence: number;
    matchedKeywords: string[];
    rule_id: string;
  }>;
  locations: StoreLocationRecord[];
  locationEvidence: Array<{
    id: string;
    evidence_type: string;
    raw_value: string;
    geocoding_provider: string | null;
    source_url: string | null;
    collected_at: string;
  }>;
  socialLinks: StoreSocialRecord[];
  contactMethods: StoreContactRecord[];
  contactEvidence: Array<{
    id: string;
    snippet: string;
    source_url: string | null;
    collected_at: string;
  }>;
  shoppingChannels: StoreShoppingChannelRecord[];
  images: StoreImageRecord[];
  sources: Array<{
    id: string;
    source_type: string;
    source_name: string;
    source_url: string;
    reliability_score: number;
    collected_at: string;
  }>;
  fieldEvidence: Array<{
    id: string;
    field_name: string;
    field_value: string;
    source_url: string;
    extraction_method: string;
    confidence_level: number;
    collected_at: string;
  }>;
  validation: {
    overall_passed: number;
    recommended_status: string;
    validated_at: string;
    checks: Array<{
      key: string;
      label: string;
      passed: boolean;
      severity: 'blocker' | 'warning' | 'info';
      message: string;
    }>;
  } | null;
}

export interface DuplicateCandidateRecord {
  id: string;
  store_a_id: string;
  store_b_id: string;
  similarity_score: number;
  reasons: string[];
  status: string;
  store_a_name: string;
  store_a_address: string | null;
  store_a_website: string | null;
  store_a_city: string | null;
  store_a_status: string;
  store_a_completeness: number;
  store_b_name: string;
  store_b_address: string | null;
  store_b_website: string | null;
  store_b_city: string | null;
  store_b_status: string;
  store_b_completeness: number;
}

export interface ExportPreviewResponse {
  valid: boolean;
  dryRun: boolean;
  stores: Array<Record<string, unknown>>;
  images: Array<Record<string, unknown>>;
  extendedMetadata: Array<Record<string, unknown>>;
  manifest: {
    exportedAt: string;
    adapterVersion: string;
    targetRepository: string;
    targetModel: string;
    storeCount: number;
    imageCount: number;
    schemaExtensionProposal: string[];
  };
  issues: Array<{
    storeId: string;
    storeName: string;
    severity: 'error' | 'warning';
    field: string;
    message: string;
  }>;
}

export interface SystemMonitorResponse {
  serverStatus: string;
  uptimeSeconds: number;
  memoryMb: number;
  workerStatus: string;
  schedulerStatus: string;
  databaseSizeBytes: number;
  storageUsageBytes: number;
  queueLength: number;
  activeJobs: number;
  requestsPerMinute: number;
  lastSuccessfulCrawlAt: string | null;
  lastBackupAt: string | null;
  adapters: Array<{ id: string; name: string; available: boolean }>;
  recentJobs: Array<{
    id: string;
    campaign_id: string | null;
    job_type: string;
    target_url: string | null;
    status: string;
    attempts: number;
    max_attempts: number;
    error_message: string | null;
    created_at: string;
    finished_at: string | null;
  }>;
  errorLogs: Array<{
    id: number;
    level: string;
    component: string;
    message: string;
    created_at: string;
  }>;
  recentLogs: Array<{
    id: number;
    level: string;
    component: string;
    message: string;
    created_at: string;
  }>;
  backups: Array<{
    filename: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}
