export interface ValidationCheckItem {
  key: string;
  label: string;
  passed: boolean;
  severity: 'blocker' | 'warning' | 'info';
  message: string;
}

export interface StoreValidationInput {
  name?: string | null;
  website?: string | null;
  websiteHttpStatus?: number | null;
  fullAddress?: string | null;
  city?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coordinatePrecision?: 'exact_storefront' | 'approximate_area' | 'none';
  hasLocationEvidence?: boolean;
  isOnlineOnly?: boolean;
  duplicateProbability?: number;
  imageCount?: number;
  sourceCount?: number;
  maxSourceReliability?: number;
  topCategoryConfidence?: number;
  updatedAt?: string | null;
}

export interface ValidationReport {
  overallPassed: boolean;
  recommendedStatus: 'pending' | 'incomplete' | 'needs_correction' | 'duplicate';
  checks: ValidationCheckItem[];
}

export function validateStoreRecord(input: StoreValidationInput): ValidationReport {
  const checks: ValidationCheckItem[] = [];

  // 1. Store name exists
  const nameValid = Boolean(input.name && input.name.trim().length >= 2);
  checks.push({
    key: 'store_name',
    label: 'Store name exists',
    passed: nameValid,
    severity: 'blocker',
    message: nameValid ? `Verified name: "${input.name?.trim()}"` : 'Store name is missing or too short.',
  });

  // 2. Website reachable (informational / warning — NEVER sufficient alone for Verified)
  const hasWebsite = Boolean(input.website);
  const websiteReachable = hasWebsite && input.websiteHttpStatus !== null && input.websiteHttpStatus !== undefined && input.websiteHttpStatus >= 200 && input.websiteHttpStatus < 400;
  checks.push({
    key: 'website_reachability',
    label: 'Website reachability',
    passed: !hasWebsite || websiteReachable,
    severity: hasWebsite ? 'warning' : 'info',
    message: !hasWebsite
      ? 'No website URL recorded (physical-only or directory listing).'
      : websiteReachable
      ? `Website responded HTTP ${input.websiteHttpStatus} (does not auto-verify storefront).`
      : `Website unreachable or unchecked (status: ${input.websiteHttpStatus ?? 'none'}).`,
  });

  // 3. Address completeness
  const addressComplete = Boolean(input.fullAddress && input.fullAddress.trim().length >= 6 && input.city);
  checks.push({
    key: 'address_completeness',
    label: 'Address completeness',
    passed: Boolean(input.isOnlineOnly) || addressComplete,
    severity: input.isOnlineOnly ? 'info' : 'blocker',
    message: input.isOnlineOnly
      ? 'Marked as online-only store.'
      : addressComplete
      ? `Complete address recorded in ${input.city}${input.country ? `, ${input.country}` : ''}.`
      : 'Street address or city is incomplete.',
  });

  // 4. Coordinate validity & evidence
  const coordsPresent =
    typeof input.latitude === 'number' &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.latitude) &&
    Number.isFinite(input.longitude) &&
    Math.abs(input.latitude) <= 90 &&
    Math.abs(input.longitude) <= 180 &&
    !(input.latitude === 0 && input.longitude === 0);

  const coordsVerified = coordsPresent && Boolean(input.hasLocationEvidence);
  checks.push({
    key: 'coordinate_validity',
    label: 'Coordinate validity & provenance',
    passed: Boolean(input.isOnlineOnly) || coordsVerified,
    severity: input.isOnlineOnly ? 'info' : 'blocker',
    message: input.isOnlineOnly
      ? 'Coordinates optional for online-only store.'
      : coordsVerified
      ? `Coordinates (${input.latitude?.toFixed(5)}, ${input.longitude?.toFixed(5)}) backed by ${input.coordinatePrecision} evidence.`
      : coordsPresent
      ? 'Coordinates exist but lack recorded location provenance.'
      : 'No verified geographic coordinates.',
  });

  // 5. Duplicate probability
  const dupProb = input.duplicateProbability || 0;
  const dupOk = dupProb < 75;
  checks.push({
    key: 'duplicate_probability',
    label: 'Duplicate probability',
    passed: dupOk,
    severity: dupProb >= 75 ? 'blocker' : dupProb >= 55 ? 'warning' : 'info',
    message: dupOk
      ? dupProb >= 55
        ? `Possible duplicate candidate (${dupProb}% similarity) requires review.`
        : 'No high-probability duplicate detected.'
      : `High duplicate probability (${dupProb}% similarity). Review in Duplicate Merge queue.`,
  });

  // 6. Image availability
  const hasImages = (input.imageCount || 0) > 0;
  checks.push({
    key: 'image_availability',
    label: 'Image availability',
    passed: hasImages,
    severity: 'warning',
    message: hasImages
      ? `${input.imageCount} real image(s) collected.`
      : 'Missing Image — no eligible store photography collected yet.',
  });

  // 7. Source reliability
  const reliableSource = (input.sourceCount || 0) > 0 && (input.maxSourceReliability || 0) >= 60;
  checks.push({
    key: 'source_reliability',
    label: 'Source reliability',
    passed: reliableSource,
    severity: 'blocker',
    message: reliableSource
      ? `${input.sourceCount} provenance source(s), max reliability ${input.maxSourceReliability}/100.`
      : 'Insufficient source provenance.',
  });

  // 8. Category confidence
  const catConf = input.topCategoryConfidence || 0;
  const catOk = catConf >= 40;
  checks.push({
    key: 'category_confidence',
    label: 'Category classification confidence',
    passed: catOk,
    severity: 'warning',
    message: catOk
      ? `Rule-based fashion category confidence ${catConf}/100.`
      : `Low category confidence (${catConf}/100); review fashion taxonomy manually.`,
  });

  // 9. Data freshness
  const ageDays = input.updatedAt
    ? Math.floor((Date.now() - new Date(input.updatedAt).getTime()) / (86400 * 1000))
    : 0;
  const fresh = ageDays <= 90;
  checks.push({
    key: 'data_freshness',
    label: 'Data freshness',
    passed: fresh,
    severity: 'info',
    message: fresh ? `Updated ${ageDays} day(s) ago.` : `Record is ${ageDays} days old and due for re-verification.`,
  });

  const blockersFailed = checks.filter((c) => c.severity === 'blocker' && !c.passed);

  // IMPORTANT RULE: Automated validation NEVER marks a store as 'verified'.
  // Stores passing automated checks go to 'pending' for explicit human/admin verification.
  let recommendedStatus: ValidationReport['recommendedStatus'] = 'pending';
  if (dupProb >= 75) {
    recommendedStatus = 'duplicate';
  } else if (!nameValid || (!input.isOnlineOnly && (!addressComplete || !coordsPresent))) {
    recommendedStatus = 'incomplete';
  } else if (blockersFailed.length > 0) {
    recommendedStatus = 'needs_correction';
  } else {
    recommendedStatus = 'pending';
  }

  return {
    overallPassed: blockersFailed.length === 0,
    recommendedStatus,
    checks,
  };
}
