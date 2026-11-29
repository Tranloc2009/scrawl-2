import React, { useEffect, useState } from 'react';
import { RefreshCw, Plus } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { OverviewResponse, ViewKey } from '../types/scout';
import { DiscoveryTrendChart, HorizontalBarList, RateMeter } from '../components/EditorialCharts';
import { StoreMap } from '../components/StoreMap';

interface OverviewViewProps {
  onNavigate: (view: ViewKey) => void;
  onOpenStore: (storeId: string) => void;
}

export function OverviewView({ onNavigate, onOpenStore }: OverviewViewProps) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await scoutApi.getOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load overview metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-lg bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-lg bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-8 text-center">
        <p className="text-sm text-[#B42318] dark:text-[#FCA5A5]">{error || 'Unable to load dashboard.'}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] rounded-lg hover:bg-[#3A4B3E] whitespace-nowrap"
        >
          Retry
        </button>
      </div>
    );
  }

  const kpiItems = [
    { label: 'Total discovered stores', value: data.kpis.totalStores },
    { label: 'Verified stores', value: data.kpis.verifiedStores },
    { label: 'Pending review', value: data.kpis.pendingReview },
    { label: 'Rejected stores', value: data.kpis.rejectedStores },
    { label: 'Collected images', value: data.kpis.totalImages },
    { label: 'Successful crawl jobs', value: data.kpis.successfulJobs },
    { label: 'Failed crawl jobs', value: data.kpis.failedJobs },
    { label: 'Discovered today', value: data.kpis.discoveredToday },
    { label: 'Countries covered', value: data.kpis.countriesCovered },
    { label: 'Cities covered', value: data.kpis.citiesCovered },
  ];

  return (
    <div className="space-y-8">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            Discovery Intelligence Overview
          </h1>
          <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
            Live operational index of discovered fashion stores, real photography, and verification progress.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#141413] dark:text-[#F2F1EC] bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('campaigns')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] dark:bg-[#5E7663] dark:hover:bg-[#4E6453] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Campaign</span>
          </button>
        </div>
      </div>

      {/* 10 KPI Grid — clean hairline matrix without nested cards */}
      <section aria-label="Key discovery metrics" className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-x divide-y divide-[#E5E3DC] dark:divide-[#2A2D28]">
          {kpiItems.map((item) => (
            <div key={item.label} className="p-5">
              <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">{item.label}</p>
              <p className="mt-2 text-2xl font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC]">
                {item.value.toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Primary Focal Anchor: Geographic Store Footprint */}
      <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
              Global & City Store Footprint
            </h2>
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92] mt-0.5">
              {data.mapPins.length} geocoded store location{data.mapPins.length === 1 ? '' : 's'} with verified or source-backed coordinates
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#63615B] dark:text-[#9C9A92]">
            <span>Verified · Olive</span>
            <span>Pending · Charcoal</span>
            <span>Duplicate · Amber</span>
          </div>
        </div>
        <StoreMap pins={data.mapPins} heightClass="h-[360px]" onSelectStore={onOpenStore} />
      </section>

      {/* Analytical Charts Row 1: Growth + Rates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
              Daily Discovery Growth
            </h2>
            <span className="text-xs text-[#63615B] dark:text-[#9C9A92]">Last 30 active days</span>
          </div>
          <DiscoveryTrendChart data={data.charts.discoveryGrowth} />
        </section>

        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 flex flex-col justify-between gap-6">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
            Pipeline Health Rates
          </h2>
          <div className="space-y-6">
            <RateMeter
              label="Crawl success rate"
              value={data.rates.crawlSuccessRate}
              subtitle={`${data.kpis.successfulJobs} succeeded · ${data.kpis.failedJobs} failed`}
            />
            <div className="border-t border-[#E5E3DC] dark:border-[#2A2D28] pt-5">
              <RateMeter
                label="Verification rate"
                value={data.rates.verificationRate}
                subtitle={`${data.kpis.verifiedStores} verified of ${data.kpis.totalStores} total stores`}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Analytical Charts Row 2: Country, Category, Image Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Stores by Country</h2>
          <HorizontalBarList
            items={data.charts.storesByCountry.map((r) => ({ label: r.country, value: r.count }))}
          />
        </section>

        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Stores by Category</h2>
          <HorizontalBarList
            items={data.charts.storesByCategory.map((r) => ({ label: r.category, value: r.count }))}
          />
        </section>

        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Image Collection</h2>
            <span className="text-xs font-mono tabular-nums text-[#63615B] dark:text-[#9C9A92]">
              {data.charts.imageStats.valid} unique / {data.charts.imageStats.duplicates} dup
            </span>
          </div>
          <HorizontalBarList
            items={data.charts.imageByType.map((r) => ({ label: r.type, value: r.count }))}
            emptyLabel="No images processed yet"
          />
        </section>
      </div>
    </div>
  );
}
