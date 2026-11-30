import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  RefreshCw,
  MapPin,
  ExternalLink,
  Phone,
  Mail,
  ShoppingBag,
  Share2,
  ImageOff,
  Edit3,
  ShieldCheck,
} from 'lucide-react';
import { scoutApi } from '../services/api';
import type { StoreDetailResponse } from '../types/scout';
import { StoreMap } from '../components/StoreMap';

interface StoreDetailViewProps {
  storeId: string;
  onBack: () => void;
  canSend: boolean;
}

export function StoreDetailView({ storeId, onBack, canSend }: StoreDetailViewProps) {
  const [detail, setDetail] = useState<StoreDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendingDraft, setSendingDraft] = useState(false);
  const [reviewUrl, setReviewUrl] = useState('');

  // Edit state
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editPriceRange, setEditPriceRange] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await scoutApi.getStoreDetail(storeId);
      setDetail(res);
      setEditName(res.store.name || '');
      setEditDescription(res.store.description || '');
      setEditAddress(res.store.full_address || '');
      setEditCity(res.store.city || '');
      setEditDistrict(res.store.district || '');
      setEditCountry(res.store.country || '');
      setEditHours(res.store.opening_hours_raw || '');
      setEditPriceRange(res.store.price_range || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được hồ sơ cửa hàng.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [storeId]);

  const crawlStatus = detail?.crawlJob?.status;
  const isCrawling = crawlStatus === 'queued' || crawlStatus === 'running';
  useEffect(() => {
    if (!isCrawling) return;
    let active = true;
    const refresh = window.setInterval(() => {
      scoutApi.getStoreDetail(storeId).then((result) => {
        if (active) setDetail(result);
      }).catch(() => {});
    }, 2500);
    return () => { active = false; window.clearInterval(refresh); };
  }, [isCrawling, storeId]);

  async function sendDraft(locationId: string) {
    setSendingDraft(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await scoutApi.sendLocalfitDraft(storeId, locationId);
      setReviewUrl(result.reviewUrl);
      setFeedback(result.status === 'published' ? 'Chi nhánh này đã được đăng trên Localfit.' : 'Đã gửi bản nháp sang Localfit để duyệt.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được bản nháp.');
    } finally {
      setSendingDraft(false);
    }
  }

  const handleStatusChange = async (status: 'verified' | 'rejected' | 'needs_correction') => {
    try {
      await scoutApi.updateStore(storeId, { verificationStatus: status });
      setFeedback(`Store status updated to ${status.replace(/_/g, ' ')}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleVerifyLocation = async () => {
    try {
      await scoutApi.updateStore(storeId, { verifyLocation: true });
      setFeedback('Đã xác nhận vị trí cửa hàng.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Location verification failed.');
    }
  };

  const handleRecrawl = async () => {
    try {
      await scoutApi.recrawlStore(storeId);
      setFeedback('Đã xếp lịch quét lại website.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to recrawl website.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await scoutApi.updateStore(storeId, {
        name: editName,
        description: editDescription || null,
        fullAddress: editAddress || null,
        city: editCity || null,
        district: editDistrict || null,
        country: editCountry || null,
        openingHoursRaw: editHours || null,
        priceRange: editPriceRange || null,
      });
      setEditing(false);
      setFeedback('Đã lưu hồ sơ cửa hàng.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save store.');
    }
  };

  const handleSetCover = async (imageId: string) => {
    try {
      await scoutApi.updateImage(imageId, { setCover: true });
      setFeedback('Đã đổi ảnh bìa.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to set cover image.');
    }
  };

  if (loading && !detail) {
    return <div className="h-96 rounded-xl bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />;
  }

  if (!detail) {
    return (
      <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-8">
        <p className="text-sm text-[#B42318]">{error || 'Không tìm thấy cửa hàng.'}</p>
        <button type="button" onClick={onBack} className="mt-4 text-xs font-medium text-[#4A5D4E] underline">
          Về danh sách cửa hàng
        </button>
      </div>
    );
  }

  const { store, locations, socialLinks, contactMethods, shoppingChannels, images, sources, categories, validation } = detail;
  const activeBranch = locations.find((location) => location.location_id === selectedLocationId) ||
    locations.find((location) => location.latitude !== null && location.longitude !== null) || locations[0] || null;
  const coverImage = images.find((i) => i.is_cover === 1) || images[0] || null;

  const activeLat = activeBranch ? activeBranch.latitude : store.latitude;
  const activeLng = activeBranch ? activeBranch.longitude : store.longitude;
  const activeAddress = activeBranch?.address || store.full_address;
  const activeGoogleMaps =
    activeBranch?.maps_url ||
    (!activeBranch && store.google_maps_url) ||
    (typeof activeLat === 'number' && typeof activeLng === 'number'
      ? `https://www.google.com/maps/search/?api=1&query=${activeLat},${activeLng}`
      : null);

  const phones = contactMethods.filter((c) => ['store_phone', 'customer_support', 'sales_hotline'].includes(c.contact_type));
  const whatsappContacts = contactMethods.filter((c) => c.contact_type === 'whatsapp');
  const zaloContacts = contactMethods.filter((c) => c.contact_type === 'zalo');
  const emails = contactMethods.filter((c) => c.contact_type === 'business_email');
  const canSendBranch = Boolean(activeBranch?.address && activeBranch.latitude !== null &&
    activeBranch.longitude !== null && (phones.length || socialLinks.length) &&
    !['rejected', 'duplicate'].includes(store.verification_status));

  return (
    <div className="space-y-8">
      {isCrawling && <p role="status" className="text-sm text-[#4A5D4E] dark:text-[#8BA88E]">Đang tìm các trang và chi nhánh. Kết quả sẽ tự cập nhật.</p>}
      {crawlStatus === 'failed' && <p role="status" className="text-sm text-[#B42318]">Không đọc được website. Kiểm tra đường dẫn hoặc thử quét lại.</p>}
      {/* Top Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#63615B] dark:text-[#9C9A92] hover:text-[#141413] dark:hover:text-[#F2F1EC] self-start"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Về kết quả tìm kiếm</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Sửa thông tin</span>
          </button>
          {store.website && (
            <button
              type="button"
              onClick={() => void handleRecrawl()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Quét lại website</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleVerifyLocation()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Xác nhận vị trí</span>
          </button>
          <button
            type="button"
            onClick={() => void handleStatusChange('rejected')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B42318] dark:text-[#FCA5A5] bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#FEF3F2] dark:hover:bg-[#3A1614] whitespace-nowrap"
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>Từ chối</span>
          </button>
          <button
            type="button"
            onClick={() => void handleStatusChange('verified')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Duyệt trong Scout</span>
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

      {/* Editorial Hero Split: Cover Image + Core Identity & Scores */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#EFECE6] dark:bg-[#161815] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl overflow-hidden min-h-[340px] relative">
          {coverImage ? (
            <img
              src={coverImage.previewUrl}
              alt={coverImage.alt_text || `${store.name} cover`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover min-h-[340px]"
            />
          ) : (
            <div className="w-full h-full min-h-[340px] flex flex-col items-center justify-center text-[#63615B] dark:text-[#9C9A92] gap-2 p-8 text-center">
              <ImageOff className="w-6 h-6 opacity-60" />
              <p className="text-sm font-medium">Chưa có ảnh</p>
              <p className="text-xs max-w-xs">
                Chưa tìm được ảnh cửa hàng từ nguồn chính thức.
              </p>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#63615B] dark:text-[#9C9A92]">
              <span className="capitalize font-medium text-[#4A5D4E] dark:text-[#8BA88E]">
                {store.verification_status.replace(/_/g, ' ')}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{store.primary_category ? store.primary_category.replace(/-/g, ' ') : 'Chưa phân loại'}</span>
              {store.last_verified_at && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Verified {store.last_verified_at.slice(0, 10)}</span>
                </>
              )}
            </div>

            <h1 className="mt-2 text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
              {store.name}
            </h1>

            <p className="mt-3 text-sm text-[#63615B] dark:text-[#9C9A92] leading-relaxed">
              {store.description || 'Description unavailable — no verified source text extracted yet.'}
            </p>

            {/* Taxonomy & Traits */}
            <dl className="mt-5 grid grid-cols-2 gap-y-3 gap-x-4 text-xs border-t border-[#E5E3DC] dark:border-[#2A2D28] pt-4">
              <div>
                <dt className="text-[#63615B] dark:text-[#9C9A92]">Khoảng giá</dt>
                <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC]">{store.price_range || 'Chưa có thông tin'}</dd>
              </div>
              <div>
                <dt className="text-[#63615B] dark:text-[#9C9A92]">Phong cách</dt>
                <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC] capitalize">
                  {store.styleTags.length ? store.styleTags.join(' · ') : 'Chưa có thông tin'}
                </dd>
              </div>
              <div>
                <dt className="text-[#63615B] dark:text-[#9C9A92]">Giao hàng</dt>
                <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC]">{store.delivery_info || 'Chưa có thông tin'}</dd>
              </div>
              <div>
                <dt className="text-[#63615B] dark:text-[#9C9A92]">Dịch vụ</dt>
                <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC]">
                  {store.services.length ? store.services.join(' · ') : 'Chưa có thông tin'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Transparent Separated Scores (NOT combined) */}
          <div className="grid grid-cols-3 gap-3 pt-4 border-t border-[#E5E3DC] dark:border-[#2A2D28]">
            <div>
              <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92]">Chất lượng dữ liệu</p>
              <p className="text-lg font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC]">
                {store.data_quality_score}/100
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92]">Khám phá</p>
              <p className="text-lg font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC]">
                {store.discovery_score}/100
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92]">Xác minh</p>
              <p className="text-lg font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC]">
                {store.verification_confidence}/100
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Inline Edit Panel */}
      {editing && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4"
        >
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Sửa hồ sơ cửa hàng</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Tên cửa hàng</label>
              <input value={editName} onChange={(e) => setEditName(e.target.value)} required className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Giờ mở cửa</label>
              <input value={editHours} onChange={(e) => setEditHours(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">Địa chỉ đầy đủ</label>
              <input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Quận hoặc phường</label>
              <input value={editDistrict} onChange={(e) => setEditDistrict(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Thành phố</label>
              <input value={editCity} onChange={(e) => setEditCity(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Quốc gia</label>
              <input value={editCountry} onChange={(e) => setEditCountry(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Khoảng giá</label>
              <input value={editPriceRange} onChange={(e) => setEditPriceRange(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">Mô tả</label>
              <textarea rows={3} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg" />
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setEditing(false)} className="px-4 py-2 text-xs text-[#63615B]">Hủy</button>
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] rounded-lg">Lưu thay đổi</button>
          </div>
        </form>
      )}

      {/* 6 Separate Completeness Indicators */}
      <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6">
        <h2 className="text-base font-medium text-[#141413] dark:text-[#F2F1EC] mb-4">
          Mức đầy đủ của hồ sơ
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            { label: 'Vị trí', val: store.completeness_location },
            { label: 'Liên hệ', val: store.completeness_contact },
            { label: 'Mạng xã hội', val: store.completeness_social },
            { label: 'Mua hàng', val: store.completeness_shopping },
            { label: 'Ảnh', val: store.completeness_image },
            { label: 'Tổng thể', val: store.completeness_overall },
          ].map((c) => (
            <div key={c.label} className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-[#63615B] dark:text-[#9C9A92]">{c.label}</span>
                <span className="font-mono tabular-nums font-medium">{c.val}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-[#ECEAE4] dark:bg-[#262924] overflow-hidden">
                <div className="h-full bg-[#4A5D4E] dark:bg-[#8BA88E]" style={{ width: `${c.val}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* MANDATORY FOUR DISTINCT SECTIONS: 1. LOCATION, 2. SOCIAL MEDIA, 3. CONTACT, 4. SHOPPING */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SECTION 1: LOCATION */}
        <section aria-labelledby="section-location" className="lg:col-span-2 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#4A5D4E] dark:text-[#8BA88E]" />
              <h2 id="section-location" className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
                Vị trí
              </h2>
            </div>

            {locations.length > 1 && (
              <div className="flex items-center gap-2">
                <label htmlFor="branch-select" className="text-xs text-[#63615B] dark:text-[#9C9A92]">
                  Chi nhánh ({locations.length})
                </label>
                <select
                  id="branch-select"
                  value={activeBranch?.location_id}
                  onChange={(e) => { setSelectedLocationId(e.target.value); setReviewUrl(''); setFeedback(null); }}
                  className="px-3 py-1.5 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
                >
                  {locations.map((loc, idx) => (
                    <option key={loc.location_id} value={loc.location_id}>
                      {loc.branch_name || `Chi nhánh ${idx + 1}`} — {loc.address || 'Chưa có địa chỉ'}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {canSend && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={store.verification_status !== 'verified' || !canSendBranch || sendingDraft || isCrawling}
                onClick={() => activeBranch && void sendDraft(activeBranch.location_id)}
                className="rounded-lg bg-[#345341] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                {sendingDraft ? 'Đang gửi…' : 'Push to LOCALFIT'}
              </button>
              {reviewUrl && <a href={reviewUrl} target="_blank" rel="noreferrer" className="text-sm underline">Mở trang duyệt Localfit</a>}
              {!canSendBranch && <p className="text-xs">Chọn chi nhánh có địa chỉ, tọa độ và số điện thoại hoặc mạng xã hội.</p>}
              {store.verification_status !== 'verified' && <p className="text-xs">Duyệt hồ sơ trong Scout để gửi chi nhánh này.</p>}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7">
              <StoreMap
                pins={
                  typeof activeLat === 'number' && typeof activeLng === 'number'
                    ? [
                        {
                          id: store.id,
                          name: activeBranch?.branch_name ? `${store.name} (${activeBranch.branch_name})` : store.name,
                          primary_category: store.primary_category,
                          city: store.city,
                          country: store.country,
                          latitude: activeLat,
                          longitude: activeLng,
                          coordinate_precision: activeBranch?.coordinate_precision || store.coordinate_precision,
                          verification_status: store.verification_status,
                          discovery_score: store.discovery_score,
                        },
                      ]
                    : []
                }
                focusCoords={
                  typeof activeLat === 'number' && typeof activeLng === 'number'
                    ? { lat: activeLat, lng: activeLng }
                    : null
                }
                heightClass="h-72"
              />
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between space-y-4 text-sm">
              <dl className="space-y-3 text-xs">
                <div>
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">Địa chỉ đầy đủ</dt>
                  <dd className="mt-0.5 text-sm font-medium text-[#141413] dark:text-[#F2F1EC]">
                    {activeAddress || 'Chưa có thông tin'}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[#63615B] dark:text-[#9C9A92]">Thành phố, khu vực</dt>
                    <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC]">
                      {[activeBranch?.district || store.district, activeBranch?.city || store.city, activeBranch?.country || store.country]
                        .filter(Boolean)
                        .join(', ') || 'Chưa có thông tin'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#63615B] dark:text-[#9C9A92]">Loại cửa hàng</dt>
                    <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC]">
                      {store.is_online_only ? 'Chỉ bán online' : 'Có cửa hàng'}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">Tọa độ GPS và độ chính xác</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[#141413] dark:text-[#F2F1EC]">
                    {typeof activeLat === 'number' && typeof activeLng === 'number'
                      ? `${activeLat.toFixed(6)}, ${activeLng.toFixed(6)} · ${(activeBranch?.coordinate_precision || store.coordinate_precision) === 'exact_storefront' ? 'Vị trí cửa hàng' : 'Vị trí gần đúng'}`
                      : 'Chưa có thông tin'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">Giờ mở cửa</dt>
                  <dd className="mt-0.5 font-medium text-[#141413] dark:text-[#F2F1EC]">
                    {activeBranch?.opening_hours || store.opening_hours_raw || 'Chưa có thông tin'}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#E5E3DC] dark:border-[#2A2D28]">
                {activeGoogleMaps ? (
                  <a
                    href={activeGoogleMaps}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg whitespace-nowrap"
                  >
                    <span>Mở Google Maps</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <span className="text-xs text-[#63615B] dark:text-[#9C9A92]">Chưa có link Google Maps</span>
                )}
                {(activeBranch?.osm_url || store.osm_url) && (
                  <a
                    href={(activeBranch?.osm_url || store.osm_url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141413] dark:text-[#F2F1EC] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                  >
                    <span>Nguồn OpenStreetMap</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {activeBranch?.source_url && <a href={activeBranch.source_url} target="_blank" rel="noreferrer" className="text-xs underline">Nguồn địa chỉ</a>}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: SOCIAL MEDIA */}
        <section aria-labelledby="section-social" className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#4A5D4E] dark:text-[#8BA88E]" />
            <h2 id="section-social" className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
              Mạng xã hội
            </h2>
          </div>

          {socialLinks.length === 0 ? (
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92] py-6">
              Chưa tìm được tài khoản mạng xã hội công khai.
            </p>
          ) : (
            <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28]">
              {socialLinks.map((soc) => (
                <div key={soc.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium capitalize text-[#141413] dark:text-[#F2F1EC]">
                      {soc.platform}
                      {soc.handle ? ` · @${soc.handle}` : ''}
                    </p>
                    <p className="text-xs font-mono text-[#63615B] dark:text-[#9C9A92] truncate">
                      {soc.url}
                    </p>
                  </div>
                  <a
                    href={soc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>Mở trang</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* SECTION 3: CONTACT */}
        <section aria-labelledby="section-contact" className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-[#4A5D4E] dark:text-[#8BA88E]" />
            <h2 id="section-contact" className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
              Liên hệ
            </h2>
          </div>

          {contactMethods.length === 0 ? (
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92] py-6">
              Chưa tìm được số điện thoại, Zalo, WhatsApp hoặc email công khai.
            </p>
          ) : (
            <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28]">
              {phones.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#63615B] dark:text-[#9C9A92] capitalize">
                      {p.contact_type.replace(/_/g, ' ')} {p.country_code ? `· ${p.country_code}` : ''}
                    </p>
                    <p className="text-sm font-mono font-medium text-[#141413] dark:text-[#F2F1EC]">
                      {p.normalized_value}
                    </p>
                  </div>
                  <a
                    href={`tel:${p.normalized_value}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                  >
                    <Phone className="w-3 h-3" />
                    <span>Gọi</span>
                  </a>
                </div>
              ))}

              {whatsappContacts.map((w) => (
                <div key={w.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">WhatsApp Business</p>
                    <p className="text-sm font-mono font-medium text-[#141413] dark:text-[#F2F1EC]">{w.normalized_value}</p>
                  </div>
                  <a
                    href={`https://wa.me/${w.normalized_value.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg whitespace-nowrap"
                  >
                    <span>WhatsApp</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ))}

              {zaloContacts.map((z) => (
                <div key={z.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">Zalo Official Contact</p>
                    <p className="text-sm font-mono font-medium text-[#141413] dark:text-[#F2F1EC]">{z.normalized_value}</p>
                  </div>
                  <a
                    href={`https://zalo.me/${z.normalized_value.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg whitespace-nowrap"
                  >
                    <span>Mở Zalo</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ))}

              {emails.map((em) => (
                <div key={em.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">Email cửa hàng</p>
                    <p className="text-sm font-mono text-[#141413] dark:text-[#F2F1EC] truncate">{em.normalized_value}</p>
                  </div>
                  <a
                    href={`mailto:${em.normalized_value}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg whitespace-nowrap"
                  >
                    <Mail className="w-3 h-3" />
                    <span>Email</span>
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* SECTION 4: SHOPPING */}
        <section aria-labelledby="section-shopping" className="lg:col-span-2 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#4A5D4E] dark:text-[#8BA88E]" />
              <h2 id="section-shopping" className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
                Kênh mua hàng
              </h2>
            </div>
            <span className="text-xs text-[#63615B] dark:text-[#9C9A92]">
              {store.online_shopping_available ? 'Có bán online' : 'Tại cửa hàng hoặc chưa xác nhận bán online'}
            </span>
          </div>

          {shoppingChannels.length === 0 && !store.website ? (
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92] py-4">
              Chưa có website chính thức hoặc kênh bán hàng.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {shoppingChannels.map((ch) => (
                <div
                  key={ch.id}
                  className="p-4 border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg flex flex-col justify-between gap-3"
                >
                  <div>
                    <p className="text-xs text-[#63615B] dark:text-[#9C9A92] capitalize">
                      {ch.channel_type.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-0.5 text-sm font-medium text-[#141413] dark:text-[#F2F1EC] truncate">
                      {ch.channel_name}
                    </p>
                  </div>
                  <a
                    href={ch.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A5D4E] dark:text-[#8BA88E] hover:underline"
                  >
                    <span>
                      {ch.channel_type === 'official_website'
                        ? 'Mở website chính thức'
                        : ch.channel_type === 'online_ordering'
                        ? 'Mở gian hàng'
                        : `Open ${ch.channel_name}`}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Collected Image Gallery */}
      <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-medium text-[#141413] dark:text-[#F2F1EC]">
            Collected Image Gallery ({images.length})
          </h2>
          <span className="text-xs text-[#63615B] dark:text-[#9C9A92]">
            Ảnh đã được tối ưu và kiểm tra trùng.
          </span>
        </div>

        {images.length === 0 ? (
          <p className="text-xs text-[#63615B] dark:text-[#9C9A92] py-6">
            Chưa thu thập được ảnh cửa hàng.
          </p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {images.map((img) => (
              <div key={img.image_id} className="border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg overflow-hidden">
                <div className="aspect-[4/3] bg-[#EFECE6] dark:bg-[#151714] overflow-hidden">
                  <img
                    src={img.thumbnailUrl}
                    alt={img.alt_text || `${store.name} ${img.image_type}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-3 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between text-[#63615B] dark:text-[#9C9A92]">
                    <span className="capitalize font-medium text-[#141413] dark:text-[#F2F1EC]">{img.image_type}</span>
                    <span className="font-mono">{img.width}×{img.height}</span>
                  </div>
                  <p className="text-[#63615B] dark:text-[#9C9A92] capitalize">
                    {img.rights_status.replace(/_/g, ' ')} {img.is_cover ? '· Cover' : ''}
                  </p>
                  {!img.is_cover && (
                    <button
                      type="button"
                      onClick={() => void handleSetCover(img.image_id)}
                      className="text-[#4A5D4E] dark:text-[#8BA88E] font-medium hover:underline"
                    >
                      Đặt làm ảnh bìa
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Classification Evidence, Validation Checks & Original Data Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
            Quy tắc phân loại và kiểm tra tự động
          </h2>
          {categories.length > 0 && (
            <div className="space-y-2 pb-4 border-b border-[#E5E3DC] dark:border-[#2A2D28]">
              {categories.map((cat) => (
                <div key={cat.id} className="text-xs flex items-baseline justify-between gap-4">
                  <div>
                    <span className="font-medium text-[#141413] dark:text-[#F2F1EC]">{cat.category_name}</span>
                    <span className="text-[#63615B] dark:text-[#9C9A92]"> · matched: {cat.matchedKeywords.join(', ')}</span>
                  </div>
                  <span className="font-mono text-[#4A5D4E] dark:text-[#8BA88E] shrink-0">{cat.confidence}%</span>
                </div>
              ))}
            </div>
          )}

          {validation && (
            <div className="space-y-2">
              {validation.checks.map((chk) => (
                <div key={chk.key} className="flex items-start justify-between gap-3 text-xs">
                  <div>
                    <p className="font-medium text-[#141413] dark:text-[#F2F1EC]">{chk.label}</p>
                    <p className="text-[#63615B] dark:text-[#9C9A92]">{chk.message}</p>
                  </div>
                  <span className={`font-medium shrink-0 ${chk.passed ? 'text-[#2B593F] dark:text-[#8BA88E]' : 'text-[#B54708] dark:text-[#FCD34D]'}`}>
                    {chk.passed ? 'Pass' : chk.severity}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
            Original Data Sources ({sources.length})
          </h2>
          <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28]">
            {sources.map((src) => (
              <div key={src.id} className="py-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#141413] dark:text-[#F2F1EC]">{src.source_name}</span>
                  <span className="font-mono text-[#63615B] dark:text-[#9C9A92]">Reliability {src.reliability_score}/100</span>
                </div>
                <a
                  href={src.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#4A5D4E] dark:text-[#8BA88E] hover:underline break-all inline-flex items-center gap-1"
                >
                  <span>{src.source_url}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <p className="text-[11px] font-mono text-[#63615B] dark:text-[#9C9A92]">
                  Collected {src.collected_at}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
