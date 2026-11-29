export interface ExpandedQuery {
  queryText: string;
  category: string;
  language: string;
  neighborhood?: string;
}

const LOCAL_TERMINOLOGY: Record<string, { lang: string; terms: Record<string, string[]> }> = {
  vietnam: {
    lang: 'vi',
    terms: {
      'vintage-stores': ['cửa hàng đồ vintage', 'tiệm vintage'],
      'thrift-stores': ['tiệm đồ si', 'shop 2hand', 'đồ secondhand'],
      'streetwear-boutiques': ['local brand streetwear', 'shop streetwear'],
      'independent-fashion-brands': ['local brand thời trang', 'thương hiệu thời trang nội địa'],
      'local-fashion-designers': ['cửa hàng thời trang thiết kế', 'studio thời trang'],
      'concept-stores': ['concept store thời trang'],
      'secondhand-designer-stores': ['ký gửi hàng hiệu', 'secondhand designer'],
    },
  },
  japan: {
    lang: 'ja',
    terms: {
      'vintage-stores': ['古着屋', 'ヴィンテージショップ'],
      'thrift-stores': ['リサイクルショップ 服', 'セカンドハンド'],
      'concept-stores': ['セレクトショップ'],
      'streetwear-boutiques': ['ストリートファッション ショップ'],
      'japanese-fashion-stores': ['ドメスティックブランド 店舗'],
    },
  },
  korea: {
    lang: 'ko',
    terms: {
      'vintage-stores': ['빈티지 샵', '구제 옷가게'],
      'concept-stores': ['편집샵'],
      'independent-fashion-brands': ['디자이너 브랜드 쇼룸'],
      'streetwear-boutiques': ['스트릿 패션 매장'],
    },
  },
  thailand: {
    lang: 'th',
    terms: {
      'vintage-stores': ['ร้านเสื้อผ้าวินเทจ'],
      'thrift-stores': ['ร้านเสื้อผ้ามือสอง'],
      'independent-fashion-brands': ['แบรนด์เสื้อผ้าไทย'],
    },
  },
  france: {
    lang: 'fr',
    terms: {
      'vintage-stores': ['friperie vintage', 'boutique vintage'],
      'concept-stores': ['concept store mode'],
      'local-fashion-designers': ['créateur de mode indépendant'],
    },
  },
};

const ENGLISH_CATEGORY_SYNONYMS: Record<string, string[]> = {
  'vintage-stores': ['vintage clothing store', 'vintage fashion boutique'],
  'thrift-stores': ['thrift store clothing', 'secondhand thrift shop'],
  'streetwear-boutiques': ['independent streetwear boutique', 'streetwear clothing shop'],
  'independent-fashion-brands': ['independent fashion brand flagship', 'local fashion brand store'],
  'local-fashion-designers': ['local fashion designer atelier', 'independent designer boutique'],
  'concept-stores': ['fashion concept store', 'curated select shop'],
  'japanese-fashion-stores': ['Japanese fashion boutique', 'Japanese denim select shop'],
  'korean-fashion-stores': ['Korean fashion boutique', 'Seoul style clothing store'],
  'minimalist-fashion-stores': ['minimalist clothing boutique', 'architectural fashion store'],
  'handmade-clothing-stores': ['handmade artisan clothing store', 'handcrafted apparel boutique'],
  'sustainable-fashion-stores': ['sustainable fashion boutique', 'slow fashion clothing store'],
  'luxury-independent-boutiques': ['luxury independent fashion boutique'],
  'sneaker-boutiques': ['independent sneaker boutique', 'limited sneaker shop'],
  'alternative-fashion': ['avant-garde fashion boutique', 'alternative clothing store'],
  'secondhand-designer-stores': ['secondhand designer consignment store', 'archive resale boutique'],
  'multi-brand-fashion-stores': ['multi-brand fashion boutique', 'curated apparel stockist'],
};

export function expandDiscoveryQueries(input: {
  country: string;
  city: string;
  neighborhoods?: string[];
  categories: string[];
  customKeywords?: string[];
  maxBudget: number;
}): ExpandedQuery[] {
  const results: ExpandedQuery[] = [];
  const seen = new Set<string>();
  const budget = Math.max(1, Math.min(300, input.maxBudget));

  const pushQuery = (q: ExpandedQuery) => {
    const key = q.queryText.trim().toLowerCase();
    if (!key || seen.has(key) || results.length >= budget) return;
    seen.add(key);
    results.push({ ...q, queryText: q.queryText.trim() });
  };

  const city = input.city.trim();
  const country = input.country.trim();
  const neighborhoods = (input.neighborhoods || []).map((n) => n.trim()).filter(Boolean);
  const categories = input.categories.length ? input.categories : ['vintage-stores', 'streetwear-boutiques', 'independent-fashion-brands'];

  // 1. Custom keywords first (highest user intent)
  for (const kw of input.customKeywords || []) {
    const clean = kw.trim();
    if (!clean) continue;
    pushQuery({ queryText: `${clean} ${city}`, category: categories[0] || 'multi-brand-fashion-stores', language: 'en' });
    for (const hood of neighborhoods) {
      pushQuery({
        queryText: `${clean} ${hood} ${city}`,
        category: categories[0] || 'multi-brand-fashion-stores',
        language: 'en',
        neighborhood: hood,
      });
    }
  }

  // 2. Category x City English terms
  for (const cat of categories) {
    const synonyms = ENGLISH_CATEGORY_SYNONYMS[cat] || [cat.replace(/-/g, ' ')];
    for (const syn of synonyms) {
      pushQuery({ queryText: `${syn} ${city}`, category: cat, language: 'en' });
    }
  }

  // 3. Local language terminology if country matches
  const lowerCountry = country.toLowerCase();
  const localConfig = Object.entries(LOCAL_TERMINOLOGY).find(([k]) => lowerCountry.includes(k))?.[1];
  if (localConfig) {
    for (const cat of categories) {
      const localTerms = localConfig.terms[cat] || [];
      for (const term of localTerms) {
        pushQuery({ queryText: `${term} ${city}`, category: cat, language: localConfig.lang });
        for (const hood of neighborhoods) {
          pushQuery({
            queryText: `${term} ${hood} ${city}`,
            category: cat,
            language: localConfig.lang,
            neighborhood: hood,
          });
        }
      }
    }
  }

  // 4. Category x Neighborhood combinations
  for (const hood of neighborhoods) {
    for (const cat of categories) {
      const syn = (ENGLISH_CATEGORY_SYNONYMS[cat] || [cat.replace(/-/g, ' ')])[0];
      pushQuery({ queryText: `${syn} ${hood} ${city}`, category: cat, language: 'en', neighborhood: hood });
    }
  }

  // 5. Country-level fallback expansion
  for (const cat of categories) {
    const syn = (ENGLISH_CATEGORY_SYNONYMS[cat] || [cat.replace(/-/g, ' ')])[0];
    pushQuery({ queryText: `${syn} ${city} ${country}`, category: cat, language: 'en' });
  }

  return results;
}
