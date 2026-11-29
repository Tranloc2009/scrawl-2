export interface CategoryRule {
  id: string;
  slug: string;
  name: string;
  localfitSlug: 'vintage' | 'thrift' | 'secondhand' | 'streetwear' | 'local-brand' | 'avant-garde';
  keywords: string[];
  weight: number;
}

export interface StyleRule {
  slug: string;
  name: string;
  keywords: string[];
}

export interface MatchedCategory {
  ruleId: string;
  slug: string;
  name: string;
  localfitSlug: 'vintage' | 'thrift' | 'secondhand' | 'streetwear' | 'local-brand' | 'avant-garde';
  confidence: number;
  matchedKeywords: string[];
}

export interface ClassificationResult {
  primaryCategory: string | null;
  categories: MatchedCategory[];
  styleTags: string[];
  evidence: Array<{ ruleId: string; category: string; keywords: string[] }>;
}

export const FASHION_CATEGORY_RULES: CategoryRule[] = [
  {
    id: 'rule_vintage',
    slug: 'vintage-stores',
    name: 'Vintage Stores',
    localfitSlug: 'vintage',
    keywords: ['vintage', 'retro', 'archive', 'deadstock', '1990s', '90s', '80s', '70s', 'đồ cổ điển', 'đồ vintage', '古着'],
    weight: 28,
  },
  {
    id: 'rule_thrift',
    slug: 'thrift-stores',
    name: 'Thrift Stores',
    localfitSlug: 'thrift',
    keywords: ['thrift', '2hand', 'second-hand', 'second hand', 'secondhand', 'si tuyển', 'đồ si', 'charity shop', 'flea'],
    weight: 28,
  },
  {
    id: 'rule_streetwear',
    slug: 'streetwear-boutiques',
    name: 'Streetwear Boutiques',
    localfitSlug: 'streetwear',
    keywords: ['streetwear', 'urban', 'skate', 'oversized', 'hoodie', 'graphic tee', 'boxy', 'street fashion', 'hype'],
    weight: 26,
  },
  {
    id: 'rule_independent_brand',
    slug: 'independent-fashion-brands',
    name: 'Independent Fashion Brands',
    localfitSlug: 'local-brand',
    keywords: ['independent brand', 'local brand', 'independent label', 'homegrown', 'cut and sew', 'cut-and-sew', 'small batch', 'saigon brand', 'hanoi brand'],
    weight: 26,
  },
  {
    id: 'rule_local_designer',
    slug: 'local-fashion-designers',
    name: 'Local Fashion Designers',
    localfitSlug: 'local-brand',
    keywords: ['atelier', 'fashion designer', 'independent designer', 'bespoke', 'tailoring', 'studio', 'maison', 'thiết kế riêng', 'nhà thiết kế'],
    weight: 25,
  },
  {
    id: 'rule_concept',
    slug: 'concept-stores',
    name: 'Concept Stores',
    localfitSlug: 'avant-garde',
    keywords: ['concept store', 'curated space', 'lifestyle boutique', 'select shop', 'gallery store', 'セレクトショップ'],
    weight: 25,
  },
  {
    id: 'rule_japanese',
    slug: 'japanese-fashion-stores',
    name: 'Japanese Fashion Stores',
    localfitSlug: 'avant-garde',
    keywords: ['japanese fashion', 'selvedge', 'osaka', 'tokyo', 'harajuku', 'amekaji', 'kapital', 'visvim', 'yohji', 'comme des garcons', 'japan denim'],
    weight: 26,
  },
  {
    id: 'rule_korean',
    slug: 'korean-fashion-stores',
    name: 'Korean Fashion Stores',
    localfitSlug: 'local-brand',
    keywords: ['korean fashion', 'seoul', 'k-fashion', 'hongdae', 'seongsu', 'thời trang hàn quốc'],
    weight: 24,
  },
  {
    id: 'rule_minimalist',
    slug: 'minimalist-fashion-stores',
    name: 'Minimalist Fashion Stores',
    localfitSlug: 'local-brand',
    keywords: ['minimalist', 'minimalism', 'monochrome', 'tonal', 'architectural', 'essentials', 'capsule wardrobe', 'tối giản'],
    weight: 24,
  },
  {
    id: 'rule_handmade',
    slug: 'handmade-clothing-stores',
    name: 'Handmade Clothing Stores',
    localfitSlug: 'local-brand',
    keywords: ['handmade', 'artisan', 'handcrafted', 'hand-dyed', 'indigo', 'linen', 'handwoven', 'thủ công', 'embroidered'],
    weight: 26,
  },
  {
    id: 'rule_sustainable',
    slug: 'sustainable-fashion-stores',
    name: 'Sustainable Fashion Stores',
    localfitSlug: 'local-brand',
    keywords: ['sustainable', 'eco-friendly', 'upcycled', 'recycled', 'ethical fashion', 'slow fashion', 'organic cotton', 'bền vững'],
    weight: 25,
  },
  {
    id: 'rule_luxury_indie',
    slug: 'luxury-independent-boutiques',
    name: 'Luxury Independent Boutiques',
    localfitSlug: 'avant-garde',
    keywords: ['luxury boutique', 'couture', 'high-end', 'silk', 'cashmere', 'runway', 'showroom', 'flagship boutique'],
    weight: 24,
  },
  {
    id: 'rule_sneaker',
    slug: 'sneaker-boutiques',
    name: 'Sneaker Boutiques',
    localfitSlug: 'streetwear',
    keywords: ['sneaker', 'sneakers', 'footwear', 'kicks', 'trainer', 'giày sneaker'],
    weight: 26,
  },
  {
    id: 'rule_alternative',
    slug: 'alternative-fashion',
    name: 'Alternative Fashion',
    localfitSlug: 'avant-garde',
    keywords: ['avant-garde', 'avant garde', 'goth', 'punk', 'darkwear', 'cyber', 'techwear', 'deconstructed', 'grunge'],
    weight: 26,
  },
  {
    id: 'rule_secondhand_designer',
    slug: 'secondhand-designer-stores',
    name: 'Secondhand Designer Stores',
    localfitSlug: 'secondhand',
    keywords: ['consignment', 'pre-loved', 'preloved', 'resale', 'designer resale', 'authenticated luxury', 'ký gửi'],
    weight: 28,
  },
  {
    id: 'rule_multibrand',
    slug: 'multi-brand-fashion-stores',
    name: 'Multi-Brand Fashion Stores',
    localfitSlug: 'local-brand',
    keywords: [
      'multi-brand',
      'multibrand',
      'stockist',
      'curated brands',
      'boutique',
      'clothing store',
      'apparel',
      'fashion shop',
      'menswear',
      'womenswear',
      'thời trang',
      'quần áo',
      'cửa hàng',
      'shop clothes',
      'shop boutique',
      'shop fashion',
    ],
    weight: 18,
  },
];

export const STYLE_TAG_RULES: StyleRule[] = [
  { slug: 'workwear', name: 'Workwear', keywords: ['workwear', 'chore coat', 'canvas', 'denim', 'carhartt', 'dickies', 'utility'] },
  { slug: 'americana', name: 'Americana', keywords: ['americana', 'western', 'heritage', 'levis', 'leather jacket', 'flannel'] },
  { slug: 'minimalism', name: 'Minimalism', keywords: ['minimal', 'minimalism', 'monochrome', 'tonal', 'clean lines', 'tối giản'] },
  { slug: 'techwear', name: 'Techwear', keywords: ['techwear', 'gore-tex', 'water-resistant', 'nylon', 'cargo', 'modular', 'outerwear'] },
  { slug: 'y2k', name: 'Y2K', keywords: ['y2k', '2000s', 'baby tee', 'baggy', 'tracksuit', 'cyber'] },
  { slug: 'archive', name: 'Archive', keywords: ['archive', 'runway', 'rare', 'collector', 'deadstock', 'japanese'] },
  { slug: 'skate', name: 'Skate', keywords: ['skate', 'skater', 'board', 'beanie', 'fleece', 'street'] },
  { slug: 'tropical-linen', name: 'Tropical Linen', keywords: ['linen', 'resort', 'breathable', 'natural fiber', 'cotton', 'handwoven'] },
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function classifyFashionStore(input: {
  name?: string | null;
  description?: string | null;
  tags?: string[];
  pageText?: string | null;
  osmTags?: Record<string, string>;
}): ClassificationResult {
  const combined = [
    input.name || '',
    input.description || '',
    ...(input.tags || []),
    input.pageText ? input.pageText.slice(0, 6000) : '',
    input.osmTags ? Object.entries(input.osmTags).map(([k, v]) => `${k} ${v}`).join(' ') : '',
  ]
    .join(' ')
    .toLowerCase();

  const categories: MatchedCategory[] = [];
  const evidence: Array<{ ruleId: string; category: string; keywords: string[] }> = [];

  for (const rule of FASHION_CATEGORY_RULES) {
    const matchedKeywords: string[] = [];
    for (const kw of rule.keywords) {
      const pattern = kw.length <= 3 ? new RegExp(`\\b${escapeRegex(kw)}\\b`, 'i') : new RegExp(escapeRegex(kw), 'i');
      if (pattern.test(combined)) {
        matchedKeywords.push(kw);
      }
    }

    if (matchedKeywords.length > 0) {
      const nameHit = rule.keywords.some((kw) => (input.name || '').toLowerCase().includes(kw));
      const rawConfidence = Math.min(
        98,
        rule.weight + matchedKeywords.length * 16 + (nameHit ? 18 : 0)
      );
      categories.push({
        ruleId: rule.id,
        slug: rule.slug,
        name: rule.name,
        localfitSlug: rule.localfitSlug,
        confidence: rawConfidence,
        matchedKeywords,
      });
      evidence.push({
        ruleId: rule.id,
        category: rule.name,
        keywords: matchedKeywords,
      });
    }
  }

  categories.sort((a, b) => b.confidence - a.confidence);

  const styleTags: string[] = [];
  for (const style of STYLE_TAG_RULES) {
    if (style.keywords.some((kw) => combined.includes(kw))) {
      styleTags.push(style.slug);
    }
  }

  return {
    primaryCategory: categories[0]?.slug || null,
    categories,
    styleTags,
    evidence,
  };
}

export interface CompletenessInput {
  name?: string | null;
  description?: string | null;
  fullAddress?: string | null;
  city?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coordinatePrecision?: 'exact_storefront' | 'approximate_area' | 'none';
  openingHoursCount?: number;
  phoneCount?: number;
  emailCount?: number;
  socialCount?: number;
  shoppingChannelCount?: number;
  website?: string | null;
  imageCount?: number;
  hasCoverImage?: boolean;
  categoryCount?: number;
  topCategoryConfidence?: number;
  sourceReliabilityAvg?: number;
  hasVerifiedLocation?: boolean;
  hasIndependentSignals?: boolean;
  websiteReachable?: boolean;
}

export interface ScoreBreakdown {
  completeness: {
    location: number;
    contact: number;
    social: number;
    shopping: number;
    image: number;
    overall: number;
  };
  dataQualityScore: number;
  discoveryScore: number;
  verificationConfidence: number;
}

export function computeStoreScores(input: CompletenessInput): ScoreBreakdown {
  // 1. Location completeness (0-100)
  let location = 0;
  if (input.fullAddress && input.fullAddress.trim().length >= 6) location += 35;
  if (input.city) location += 15;
  if (input.country) location += 10;
  if (typeof input.latitude === 'number' && typeof input.longitude === 'number') {
    location += input.coordinatePrecision === 'exact_storefront' ? 25 : 15;
  }
  if ((input.openingHoursCount || 0) > 0) location += 15;

  // 2. Contact completeness (0-100)
  let contact = 0;
  if ((input.phoneCount || 0) > 0) contact += 55;
  if ((input.emailCount || 0) > 0) contact += 45;

  // 3. Social media completeness (0-100)
  const socialCount = input.socialCount || 0;
  const social = socialCount === 0 ? 0 : socialCount === 1 ? 55 : socialCount === 2 ? 80 : 100;

  // 4. Shopping channel completeness (0-100)
  let shopping = 0;
  if (input.website) shopping += 50;
  if ((input.shoppingChannelCount || 0) >= 1) shopping += 30;
  if ((input.shoppingChannelCount || 0) >= 2) shopping += 20;

  // 5. Image completeness (0-100)
  let image = 0;
  const imgCount = input.imageCount || 0;
  if (imgCount >= 1) image += 45;
  if (imgCount >= 3) image += 25;
  if (input.hasCoverImage) image += 30;

  // 6. Overall profile completeness (weighted average)
  const coreBonus = (input.name ? 50 : 0) + (input.description && input.description.length >= 20 ? 50 : 0);
  const overall = Math.round(
    location * 0.25 +
      contact * 0.15 +
      social * 0.15 +
      shopping * 0.15 +
      image * 0.15 +
      coreBonus * 0.15
  );

  // Separate transparent scores
  const sourceReliability = Math.max(0, Math.min(100, input.sourceReliabilityAvg || 50));
  const categoryConfidence = Math.max(0, Math.min(100, input.topCategoryConfidence || 0));

  const dataQualityScore = Math.round(
    overall * 0.55 +
      (input.websiteReachable ? 15 : 0) +
      (image > 0 ? 15 : 0) +
      (location >= 60 ? 15 : 0)
  );

  const discoveryScore = Math.round(
    overall * 0.3 +
      sourceReliability * 0.2 +
      categoryConfidence * 0.25 +
      (image > 0 ? 10 : 0) +
      (input.hasIndependentSignals ? 15 : 5)
  );

  // Verification confidence strictly requires provenance, NOT just website HTTP 200
  let verificationConfidence = 0;
  if (input.hasVerifiedLocation) verificationConfidence += 35;
  else if (input.coordinatePrecision === 'exact_storefront') verificationConfidence += 20;
  else if (input.coordinatePrecision === 'approximate_area') verificationConfidence += 8;

  verificationConfidence += Math.round(sourceReliability * 0.25);
  if (input.fullAddress) verificationConfidence += 15;
  if ((input.phoneCount || 0) > 0 || (input.emailCount || 0) > 0) verificationConfidence += 10;
  if (image > 0) verificationConfidence += 10;
  if (categoryConfidence >= 50) verificationConfidence += 5;

  return {
    completeness: {
      location: Math.min(100, location),
      contact: Math.min(100, contact),
      social: Math.min(100, social),
      shopping: Math.min(100, shopping),
      image: Math.min(100, image),
      overall: Math.min(100, overall),
    },
    dataQualityScore: Math.min(100, dataQualityScore),
    discoveryScore: Math.min(100, discoveryScore),
    verificationConfidence: Math.min(100, verificationConfidence),
  };
}
