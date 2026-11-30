import React, { useEffect, useState } from 'react';
import { Play, Pause, Square, RotateCcw, Plus, Trash2, Globe } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { CampaignRecord } from '../types/scout';

interface CampaignsViewProps {
  onOpenStore?: (storeId: string) => void;
}

const DEFAULT_CATEGORIES = [
  'vintage-stores',
  'thrift-stores',
  'streetwear-boutiques',
  'independent-fashion-brands',
  'local-fashion-designers',
  'concept-stores',
  'japanese-fashion-stores',
  'korean-fashion-stores',
  'minimalist-fashion-stores',
  'handmade-clothing-stores',
  'sustainable-fashion-stores',
  'luxury-independent-boutiques',
  'sneaker-boutiques',
  'alternative-fashion',
  'secondhand-designer-stores',
  'multi-brand-fashion-stores',
];
const AUTO_SCOUT_NAME = 'Auto Scout · TP.HCM';

export function CampaignsView({ onOpenStore }: CampaignsViewProps) {
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showDirectCrawl, setShowDirectCrawl] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState('');
  const [country, setCountry] = useState('Vietnam');
  const [city, setCity] = useState('Ho Chi Minh City');
  const [neighborhoods, setNeighborhoods] = useState('District 1, District 3, Thao Dien');
  const [keywords, setKeywords] = useState('vintage clothing store, independent streetwear boutique, local fashion brand');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    'vintage-stores',
    'streetwear-boutiques',
    'independent-fashion-brands',
  ]);
  const [seedUrls, setSeedUrls] = useState('');
  const [maxPages, setMaxPages] = useState(10);
  const [crawlDepth, setCrawlDepth] = useState(3);
  const [maxRequests, setMaxRequests] = useState(15);
  const [scheduleInterval, setScheduleInterval] = useState(1440);
  const [enabled, setEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Direct URL crawl state
  const [directUrl, setDirectUrl] = useState('');
  const [directName, setDirectName] = useState('');
  const [directCountry, setDirectCountry] = useState('Vietnam');
  const [directCity, setDirectCity] = useState('Ho Chi Minh City');

  const load = async () => {
    try {
      const res = await scoutApi.getCampaigns();
      setCampaigns(res.campaigns);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được các đợt tìm kiếm.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 6000);
    return () => clearInterval(timer);
  }, []);

  const toggleCategory = (slug: string) => {
    setSelectedCategories((prev) =>
      prev.includes(slug) ? prev.filter((c) => c !== slug) : [...prev, slug]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      await scoutApi.createCampaign({
        name,
        country,
        city,
        neighborhoods: neighborhoods.split(',').map((s) => s.trim()).filter(Boolean),
        keywords: keywords.split(',').map((s) => s.trim()).filter(Boolean),
        categories: selectedCategories,
        seedUrls: seedUrls.split('\n').map((s) => s.trim()).filter(Boolean),
        maxPages,
        crawlDepth,
        maxRequests,
        scheduleIntervalMinutes: scheduleInterval,
        enabled,
        runImmediately: true,
      });
      setFeedback(`Đã xếp lịch tìm kiếm cho ${name}.`);
      setName('');
      setSeedUrls('');
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được đợt tìm kiếm.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectCrawl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await scoutApi.crawlDirectUrl({
        url: directUrl,
        name: directName || undefined,
        country: directCountry || undefined,
        city: directCity || undefined,
      });
      setFeedback('Đã xếp lịch quét website.');
      setDirectUrl('');
      setDirectName('');
      setShowDirectCrawl(false);
      if (onOpenStore) onOpenStore(res.storeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thêm được website vào hàng đợi.');
    } finally {
      setSubmitting(false);
    }
  };

  async function startAutoScout() {
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const existing = campaigns.find((campaign) => campaign.name === AUTO_SCOUT_NAME);
      if (existing) {
        await scoutApi.campaignAction(existing.id, 'resume');
      } else {
        await scoutApi.createCampaign({ name: AUTO_SCOUT_NAME, country: 'Vietnam', city: 'Ho Chi Minh City',
          neighborhoods: ['Quận 1', 'Quận 3', 'Phú Nhuận', 'Bình Thạnh', 'Thảo Điền', 'Quận 7'],
          keywords: ['thời trang local brand', 'vintage', 'secondhand', 'streetwear'],
          seedUrls: ['https://www.levents.asia/', 'https://hades.vn/', 'https://dico.vn/'],
          categories: ['vintage-stores', 'thrift-stores', 'streetwear-boutiques', 'independent-fashion-brands'],
          maxPages: 8, crawlDepth: 2, maxRequests: 18, scheduleIntervalMinutes: 360, enabled: true, runImmediately: true });
      }
      setFeedback('Đã xếp lịch Auto Scout. Scout tìm shop ngay và tiếp tục mỗi 6 giờ khi ứng dụng đang chạy.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không khởi động được Auto Scout.');
    } finally {
      setSubmitting(false);
    }
  }

  const handleAction = async (id: string, action: 'run' | 'pause' | 'resume' | 'stop' | 'restart') => {
    setError(null);
    try {
      await scoutApi.campaignAction(id, action);
      setFeedback(`Campaign action "${action}" applied.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Campaign action failed.');
    }
  };

  const handleToggleEnabled = async (c: CampaignRecord) => {
    try {
      await scoutApi.updateCampaign(c.id, { enabled: !c.enabled });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không cập nhật được đợt tìm kiếm.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await scoutApi.deleteCampaign(id);
      setFeedback('Campaign removed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được đợt tìm kiếm.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            Tìm cửa hàng
          </h1>
          <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
            Tìm theo khu vực trên OpenStreetMap hoặc quét từ website chính thức của cửa hàng.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" disabled={submitting || loading} onClick={() => void startAutoScout()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#345341] px-4 py-2 text-xs font-medium text-white disabled:opacity-50">
            <Play className="h-3.5 w-3.5" /> Bật Auto Scout
          </button>
          <button
            type="button"
            onClick={() => {
              setShowDirectCrawl((v) => !v);
              setShowCreate(false);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#141413] dark:text-[#F2F1EC] bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Dán link cửa hàng</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreate((v) => !v);
              setShowDirectCrawl(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] dark:bg-[#5E7663] dark:hover:bg-[#4E6453] rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tìm theo khu vực</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="text-xs text-[#2B4C35] dark:text-[#A7D7B4] bg-[#EEF5F0] dark:bg-[#19281D] border border-[#C6DFCD] dark:border-[#2B4633] rounded-lg px-4 py-3">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="text-xs text-[#B42318] dark:text-[#FCA5A5] bg-[#FEF3F2] dark:bg-[#3A1614] border border-[#FECDCA] dark:border-[#5C2320] rounded-lg px-4 py-3">
          {error}
        </div>
      )}

      {/* Direct Single Website Crawl Form */}
      {showDirectCrawl && (
        <form
          onSubmit={handleDirectCrawl}
          className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4"
        >
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
            Quét website cửa hàng
          </h2>
          <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">
            Submit any public fashion boutique website to crawl homepage, About, Contact, Locations, Collections, extract real images, social accounts, E.164 contacts, and classify deterministically.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="direct-url" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Link website chính thức
              </label>
              <input
                id="direct-url"
                type="url"
                required
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="https://example-boutique.com"
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="direct-name" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Tên cửa hàng (không bắt buộc)
              </label>
              <input
                id="direct-name"
                type="text"
                value={directName}
                onChange={(e) => setDirectName(e.target.value)}
                placeholder="Để trống để tự nhận diện"
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="direct-country" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Quốc gia (để chuẩn hóa số điện thoại và địa chỉ)
              </label>
              <input
                id="direct-country"
                type="text"
                value={directCountry}
                onChange={(e) => setDirectCountry(e.target.value)}
                placeholder="Việt Nam, Nhật Bản, Pháp…"
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="direct-city" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Thành phố
              </label>
              <input
                id="direct-city"
                type="text"
                value={directCity}
                onChange={(e) => setDirectCity(e.target.value)}
                placeholder="TP.HCM, Tokyo…"
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowDirectCrawl(false)}
              className="px-4 py-2 text-xs font-medium text-[#63615B] dark:text-[#9C9A92] hover:text-[#141413] dark:hover:text-[#F2F1EC]"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg disabled:opacity-60"
            >
              {submitting ? 'Đang xếp lịch…' : 'Bắt đầu quét website'}
            </button>
          </div>
        </form>
      )}

      {/* Create Campaign Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-5"
        >
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
            Tìm theo khu vực
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cmp-name" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Tên đợt tìm kiếm
              </label>
              <input
                id="cmp-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ví dụ: Vintage và streetwear TP.HCM"
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-country" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Quốc gia
              </label>
              <input
                id="cmp-country"
                type="text"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-city" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Thành phố
              </label>
              <input
                id="cmp-city"
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cmp-keywords" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Từ khóa, cách nhau bằng dấu phẩy
              </label>
              <input
                id="cmp-keywords"
                type="text"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-hoods" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Phường hoặc quận, cách nhau bằng dấu phẩy
              </label>
              <input
                id="cmp-hoods"
                type="text"
                value={neighborhoods}
                onChange={(e) => setNeighborhoods(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-2">
              Fashion Categories ({selectedCategories.length} selected)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_CATEGORIES.map((slug) => {
                const active = selectedCategories.includes(slug);
                return (
                  <button
                    key={slug}
                    type="button"
                    onClick={() => toggleCategory(slug)}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap capitalize ${
                      active
                        ? 'bg-[#4A5D4E] text-white border-[#4A5D4E] dark:bg-[#5E7663] dark:border-[#5E7663]'
                        : 'bg-[#F8F7F4] dark:bg-[#111210] text-[#63615B] dark:text-[#9C9A92] border-[#DCD9D0] dark:border-[#2E312C] hover:text-[#141413] dark:hover:text-[#F2F1EC]'
                    }`}
                  >
                    {slug.replace(/-/g, ' ')}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="cmp-seeds" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
              Website gợi ý (không bắt buộc, mỗi dòng một link)
            </label>
            <textarea
              id="cmp-seeds"
              rows={3}
              value={seedUrls}
              onChange={(e) => setSeedUrls(e.target.value)}
              placeholder="https://official-boutique-website.com"
              className="w-full px-3 py-2 text-sm font-mono bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label htmlFor="cmp-pages" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Số trang tối đa cho mỗi website
              </label>
              <input
                id="cmp-pages"
                type="number"
                min={1}
                max={10}
                value={maxPages}
                onChange={(e) => setMaxPages(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-depth" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Số cấp liên kết
              </label>
              <input
                id="cmp-depth"
                type="number"
                min={1}
                max={3}
                value={crawlDepth}
                onChange={(e) => setCrawlDepth(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-maxreq" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Giới hạn yêu cầu
              </label>
              <input
                id="cmp-maxreq"
                type="number"
                min={3}
                max={100}
                value={maxRequests}
                onChange={(e) => setMaxRequests(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cmp-interval" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1">
                Quét lại sau (phút)
              </label>
              <input
                id="cmp-interval"
                type="number"
                min={15}
                max={43200}
                value={scheduleInterval}
                onChange={(e) => setScheduleInterval(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[#E5E3DC] dark:border-[#2A2D28]">
            <label className="inline-flex items-center gap-2 text-xs text-[#141413] dark:text-[#F2F1EC]">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-[#DCD9D0]"
              />
              <span>Bắt đầu tìm ngay và bật lịch tự động</span>
            </label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-xs font-medium text-[#63615B] dark:text-[#9C9A92]"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? 'Đang bắt đầu…' : 'Bắt đầu tìm'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Campaign List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />
          ))}
        </div>
      ) : campaigns.length === 0 ? (
        <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-12 text-center">
          <h2 className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
            Chưa có đợt tìm kiếm nào
          </h2>
          <p className="mt-2 text-sm text-[#63615B] dark:text-[#9C9A92] max-w-md mx-auto">
            Chọn thành phố và nhóm thời trang, hoặc dán trực tiếp website của một cửa hàng.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tạo đợt tìm kiếm đầu tiên</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {campaigns.map((c) => (
            <article
              key={c.id}
              className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-5"
            >
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#63615B] dark:text-[#9C9A92]">
                    <span className="font-medium capitalize text-[#4A5D4E] dark:text-[#8BA88E]">{c.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c.city}, {c.country}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Depth {c.crawl_depth} / Max {c.max_requests} req</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Every {c.schedule_interval_minutes}m</span>
                    {c.active_jobs > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#4A5D4E] dark:text-[#8BA88E]">{c.active_jobs} active job(s)</span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">{c.name}</h2>
                  {c.categories.length > 0 && (
                    <p className="mt-1 text-xs text-[#63615B] dark:text-[#9C9A92] capitalize">
                      {c.categories.map((cat) => cat.replace(/-/g, ' ')).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleEnabled(c)}
                    className="px-3 py-1.5 text-xs font-medium border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg text-[#141413] dark:text-[#F2F1EC] hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                  >
                    {c.enabled ? 'Tắt' : 'Bật'}
                  </button>
                  {c.status === 'running' ? (
                    <button
                      type="button"
                      onClick={() => void handleAction(c.id, 'pause')}
                      aria-label={`Pause ${c.name}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Tạm dừng</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAction(c.id, c.status === 'paused' ? 'resume' : 'run')}
                      aria-label={`${c.status === 'paused' ? 'Tiếp tục' : 'Chạy'} ${c.name}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{c.status === 'paused' ? 'Tiếp tục' : 'Chạy ngay'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleAction(c.id, 'stop')}
                    aria-label={`Stop ${c.name}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Dừng</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAction(c.id, 'restart')}
                    aria-label={`Restart ${c.name}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Chạy lại</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(c.id)}
                    aria-label={`Delete ${c.name}`}
                    className="p-1.5 text-[#63615B] hover:text-[#B42318] dark:text-[#9C9A92] dark:hover:text-[#FCA5A5] rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Campaign Telemetry Strip */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-4 pt-4 border-t border-[#E5E3DC] dark:border-[#2A2D28]">
                {[
                  { label: 'Tìm thấy', value: c.discovered_count },
                  { label: 'Đã quét', value: c.extracted_count },
                  { label: 'Trùng lặp', value: c.duplicate_count },
                  { label: 'Thất bại', value: c.failed_count },
                  { label: 'Chờ duyệt', value: c.awaiting_verification },
                  { label: 'Đã duyệt', value: c.approved_count },
                ].map((stat) => (
                  <div key={stat.label}>
                    <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92]">{stat.label}</p>
                    <p className="mt-0.5 text-lg font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC]">
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
