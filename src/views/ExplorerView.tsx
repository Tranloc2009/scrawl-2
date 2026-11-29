import React, { useEffect, useState } from 'react';
import { LayoutGrid, Table as TableIcon, Map as MapIcon, Search, ExternalLink, ImageOff } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { StoreListItem, ViewKey } from '../types/scout';
import { StoreMap } from '../components/StoreMap';

interface ExplorerViewProps {
  onOpenStore: (storeId: string) => void;
  onNavigate: (view: ViewKey) => void;
}

function statusLabelColor(status: string): string {
  switch (status) {
    case 'verified':
      return 'text-[#2B593F] dark:text-[#8BA88E]';
    case 'rejected':
      return 'text-[#B42318] dark:text-[#FCA5A5]';
    case 'duplicate':
    case 'needs_correction':
      return 'text-[#B54708] dark:text-[#FCD34D]';
    default:
      return 'text-[#63615B] dark:text-[#9C9A92]';
  }
}

export function ExplorerView({ onOpenStore, onNavigate }: ExplorerViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'map'>('grid');
  const [stores, setStores] = useState<StoreListItem[]>([]);
  const [facets, setFacets] = useState<{ countries: string[]; cities: string[] }>({ countries: [], cities: [] });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [category, setCategory] = useState('');
  const [style, setStyle] = useState('');
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await scoutApi.getStores({
        search,
        country,
        city,
        category,
        style,
        status,
        dateFrom,
      });
      setStores(res.stores);
      setFacets(res.facets);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [country, city, category, style, status, dateFrom]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            Discovery Explorer
          </h1>
          <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
            {stores.length} real discovered fashion store{stores.length === 1 ? '' : 's'} matching current filters.
          </p>
        </div>

        {/* View Mode Segmented Control */}
        <div className="inline-flex items-center p-1 bg-[#EFECE6] dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg shrink-0">
          {[
            { id: 'grid' as const, label: 'Grid', icon: LayoutGrid },
            { id: 'table' as const, label: 'Table', icon: TableIcon },
            { id: 'map' as const, label: 'Map', icon: MapIcon },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#262924] text-[#141413] dark:text-[#F2F1EC] shadow-xs'
                    : 'text-[#63615B] dark:text-[#9C9A92] hover:text-[#141413] dark:hover:text-[#F2F1EC]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3"
      >
        <div className="sm:col-span-2 lg:col-span-6 relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#63615B]" />
          <input
            type="search"
            aria-label="Search stores"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store, domain, address..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
          />
        </div>

        <select
          aria-label="Filter by country"
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
        >
          <option value="">All countries</option>
          {facets.countries.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          aria-label="Filter by city"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
        >
          <option value="">All cities</option>
          {facets.cities.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
        >
          <option value="">All categories</option>
          <option value="vintage-stores">Vintage Stores</option>
          <option value="thrift-stores">Thrift Stores</option>
          <option value="streetwear-boutiques">Streetwear Boutiques</option>
          <option value="independent-fashion-brands">Independent Brands</option>
          <option value="local-fashion-designers">Local Designers</option>
          <option value="concept-stores">Concept Stores</option>
          <option value="japanese-fashion-stores">Japanese Fashion</option>
          <option value="minimalist-fashion-stores">Minimalist Fashion</option>
          <option value="secondhand-designer-stores">Secondhand Designer</option>
          <option value="multi-brand-fashion-stores">Multi-Brand Stores</option>
        </select>

        <select
          aria-label="Filter by style"
          value={style}
          onChange={(e) => setStyle(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
        >
          <option value="">All styles</option>
          <option value="workwear">Workwear</option>
          <option value="minimalism">Minimalism</option>
          <option value="techwear">Techwear</option>
          <option value="archive">Archive</option>
          <option value="skate">Skate</option>
          <option value="y2k">Y2K</option>
          <option value="americana">Americana</option>
          <option value="tropical-linen">Tropical Linen</option>
        </select>

        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="needs_correction">Needs correction</option>
          <option value="incomplete">Incomplete</option>
          <option value="duplicate">Duplicate</option>
          <option value="rejected">Rejected</option>
        </select>

        <input
          type="date"
          aria-label="Discovered from date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="lg:col-span-3 px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
        />
      </form>

      {/* Content State */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-80 rounded-xl bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />
          ))}
        </div>
      ) : stores.length === 0 ? (
        <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-12 text-center">
          <h2 className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
            No discovered stores yet
          </h2>
          <p className="mt-2 text-sm text-[#63615B] dark:text-[#9C9A92] max-w-md mx-auto">
            Scout never fabricates sample stores. Launch a discovery campaign or crawl a real fashion boutique website to populate the explorer.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('campaigns')}
            className="mt-5 px-4 py-2.5 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg"
          >
            Open Discovery Campaigns
          </button>
        </div>
      ) : viewMode === 'map' ? (
        <StoreMap
          pins={stores
            .filter((s) => typeof s.latitude === 'number' && typeof s.longitude === 'number')
            .map((s) => ({
              id: s.id,
              name: s.name,
              primary_category: s.primary_category,
              city: s.city,
              country: s.country,
              latitude: s.latitude!,
              longitude: s.longitude!,
              coordinate_precision: s.coordinate_precision,
              verification_status: s.verification_status,
              discovery_score: s.discovery_score,
            }))}
          heightClass="h-[560px]"
          onSelectStore={onOpenStore}
        />
      ) : viewMode === 'table' ? (
        <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E3DC] dark:border-[#2A2D28] text-[11px] font-medium text-[#63615B] dark:text-[#9C9A92]">
                <th className="py-3 px-4">Store</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4 text-right">Images</th>
                <th className="py-3 px-4 text-right">Completeness</th>
                <th className="py-3 px-4 text-right">Score</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] text-xs">
              {stores.map((s) => (
                <tr key={s.id} className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E201D] transition-colors">
                  <td className="py-3 px-4 font-medium text-[#141413] dark:text-[#F2F1EC]">
                    <div>{s.name}</div>
                    {s.website_domain && (
                      <span className="text-[11px] font-mono text-[#63615B] dark:text-[#9C9A92]">{s.website_domain}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 capitalize text-[#63615B] dark:text-[#9C9A92]">
                    {s.primary_category ? s.primary_category.replace(/-/g, ' ') : 'Unclassified'}
                  </td>
                  <td className="py-3 px-4 text-[#63615B] dark:text-[#9C9A92]">
                    {[s.city, s.country].filter(Boolean).join(', ') || 'Unavailable'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{s.image_count}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{s.completeness_overall}%</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{s.discovery_score}</td>
                  <td className={`py-3 px-4 font-medium capitalize ${statusLabelColor(s.verification_status)}`}>
                    {s.verification_status.replace(/_/g, ' ')}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenStore(s.id)}
                      className="text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] hover:underline whitespace-nowrap"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {stores.map((s) => (
            <article
              key={s.id}
              className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl overflow-hidden flex flex-col"
            >
              {/* Large Editorial Image Area */}
              <div className="aspect-[16/10] bg-[#EFECE6] dark:bg-[#151714] relative overflow-hidden">
                {s.coverUrl ? (
                  <img
                    src={s.coverUrl}
                    alt={`${s.name} store photography`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[#63615B] dark:text-[#9C9A92] gap-2 p-6 text-center">
                    <ImageOff className="w-5 h-5 opacity-60" />
                    <span className="text-xs font-medium">Missing Image</span>
                    <span className="text-[11px] opacity-75">No eligible real storefront photography collected yet</span>
                  </div>
                )}
              </div>

              {/* Clean Unboxed Metadata */}
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#63615B] dark:text-[#9C9A92]">
                    <span className="capitalize">{s.primary_category ? s.primary_category.replace(/-/g, ' ') : 'Unclassified'}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-medium capitalize ${statusLabelColor(s.verification_status)}`}>
                      {s.verification_status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <h2 className="mt-1.5 text-xl font-medium text-[#141413] dark:text-[#F2F1EC] leading-snug">
                    <button
                      type="button"
                      onClick={() => onOpenStore(s.id)}
                      className="text-left hover:text-[#4A5D4E] dark:hover:text-[#8BA88E] transition-colors"
                    >
                      {s.name}
                    </button>
                  </h2>

                  <p className="mt-1 text-xs text-[#63615B] dark:text-[#9C9A92] line-clamp-1">
                    {s.full_address || [s.district, s.city, s.country].filter(Boolean).join(', ') || 'Location unavailable'}
                  </p>

                  {/* Website & Social Links */}
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#63615B] dark:text-[#9C9A92]">
                    {s.website && (
                      <a
                        href={s.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#4A5D4E] dark:text-[#8BA88E] hover:underline"
                      >
                        <span>{s.website_domain || 'Website'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {s.socialLinks.slice(0, 3).map((sl) => (
                      <a
                        key={`${sl.platform}-${sl.url}`}
                        href={sl.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="capitalize hover:text-[#141413] dark:hover:text-[#F2F1EC] hover:underline"
                      >
                        {sl.platform}
                      </a>
                    ))}
                  </div>
                </div>

                {/* Bottom Metrics Row */}
                <div className="pt-3 border-t border-[#E5E3DC] dark:border-[#2A2D28] flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 font-mono tabular-nums text-[#63615B] dark:text-[#9C9A92] min-w-0 truncate">
                    <span>{s.image_count} img</span>
                    <span aria-hidden="true">·</span>
                    <span>{s.completeness_overall}%</span>
                    <span aria-hidden="true">·</span>
                    <span>Score {s.discovery_score}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenStore(s.id)}
                    className="font-medium text-[#4A5D4E] dark:text-[#8BA88E] hover:underline whitespace-nowrap shrink-0"
                  >
                    Open Profile
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
