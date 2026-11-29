import React, { useEffect, useState } from 'react';
import { Trash2, Star, ExternalLink, ImageOff } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { StoreImageRecord } from '../types/scout';

interface ImageLibraryViewProps {
  onOpenStore: (storeId: string) => void;
}

export function ImageLibraryView({ onOpenStore }: ImageLibraryViewProps) {
  const [images, setImages] = useState<StoreImageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [imageType, setImageType] = useState('');
  const [rightsStatus, setRightsStatus] = useState('');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [selected, setSelected] = useState<StoreImageRecord | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await scoutApi.getImages({
        imageType,
        rightsStatus,
        duplicatesOnly: duplicatesOnly ? 'true' : '',
      });
      setImages(res.images);
      if (selected) {
        const refreshed = res.images.find((i) => i.image_id === selected.image_id) || null;
        setSelected(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load image library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [imageType, rightsStatus, duplicatesOnly]);

  const handleSetCover = async (imageId: string) => {
    setError(null);
    try {
      await scoutApi.updateImage(imageId, { setCover: true });
      setFeedback('Store cover image updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to set cover image.');
    }
  };

  const handleUpdateRights = async (imageId: string, nextRights: string) => {
    setError(null);
    try {
      await scoutApi.updateImage(imageId, { rightsStatus: nextRights });
      setFeedback('Image rights status updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update rights.');
    }
  };

  const handleDelete = async (imageId: string) => {
    setError(null);
    try {
      await scoutApi.deleteImage(imageId);
      setFeedback('Image removed from storage.');
      if (selected?.image_id === imageId) setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete image.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            Image Library
          </h1>
          <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
            {images.length} real collected store image{images.length === 1 ? '' : 's'} processed via Sharp with SHA-256 and perceptual dHash verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by image type"
            value={imageType}
            onChange={(e) => setImageType(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
          >
            <option value="">All image types</option>
            <option value="cover">Cover</option>
            <option value="storefront">Storefront</option>
            <option value="interior">Interior</option>
            <option value="product">Product</option>
            <option value="collection">Collection</option>
            <option value="lifestyle">Lifestyle</option>
            <option value="logo">Logo</option>
          </select>

          <select
            aria-label="Filter by rights status"
            value={rightsStatus}
            onChange={(e) => setRightsStatus(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
          >
            <option value="">All rights statuses</option>
            <option value="permitted">Permitted</option>
            <option value="internal_review_only">Internal review only</option>
            <option value="rights_unknown">Rights unknown</option>
            <option value="restricted">Restricted</option>
          </select>

          <button
            type="button"
            onClick={() => setDuplicatesOnly((v) => !v)}
            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              duplicatesOnly
                ? 'bg-[#4A5D4E] text-white border-[#4A5D4E]'
                : 'bg-white dark:bg-[#191B18] text-[#141413] dark:text-[#F2F1EC] border-[#DCD9D0] dark:border-[#2E312C]'
            }`}
          >
            {duplicatesOnly ? 'Showing duplicates' : 'Duplicates only'}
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

      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-60 rounded-xl bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />
          ))}
        </div>
      ) : images.length === 0 ? (
        <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-12 text-center space-y-2">
          <ImageOff className="w-6 h-6 mx-auto text-[#63615B] opacity-60" />
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">No matching images</h2>
          <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">
            Images appear automatically once the website crawler downloads and optimizes real photography from official store pages.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className={`${selected ? 'lg:col-span-8' : 'lg:col-span-12'} grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5`}>
            {images.map((img) => (
              <article
                key={img.image_id}
                className={`bg-white dark:bg-[#191B18] border rounded-xl overflow-hidden transition-colors ${
                  selected?.image_id === img.image_id
                    ? 'border-[#4A5D4E] dark:border-[#8BA88E]'
                    : 'border-[#E5E3DC] dark:border-[#2A2D28]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelected(img)}
                  className="block w-full aspect-[4/3] bg-[#EFECE6] dark:bg-[#151714] overflow-hidden text-left"
                >
                  <img
                    src={img.thumbnailUrl}
                    alt={img.alt_text || `${img.store_name || 'Store'} ${img.image_type}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>

                <div className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[#63615B] dark:text-[#9C9A92]">
                    <span className="capitalize font-medium text-[#141413] dark:text-[#F2F1EC]">
                      {img.image_type} {img.is_cover ? '· Cover' : ''} {img.is_duplicate ? '· Duplicate' : ''}
                    </span>
                    <span className="font-mono tabular-nums">{img.width}×{img.height}</span>
                  </div>

                  {img.store_name && (
                    <button
                      type="button"
                      onClick={() => onOpenStore(img.store_id)}
                      className="text-left font-medium text-[#4A5D4E] dark:text-[#8BA88E] hover:underline truncate block w-full"
                    >
                      {img.store_name}
                    </button>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-[#E5E3DC] dark:border-[#2A2D28]">
                    <span className="text-[11px] text-[#63615B] dark:text-[#9C9A92] capitalize">
                      {img.rights_status.replace(/_/g, ' ')}
                    </span>
                    <div className="flex items-center gap-2">
                      {!img.is_cover && (
                        <button
                          type="button"
                          onClick={() => void handleSetCover(img.image_id)}
                          aria-label={`Set image ${img.image_id} as cover`}
                          className="p-1 text-[#63615B] hover:text-[#4A5D4E] dark:text-[#9C9A92] dark:hover:text-[#8BA88E]"
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete(img.image_id)}
                        aria-label={`Delete image ${img.image_id}`}
                        className="p-1 text-[#63615B] hover:text-[#B42318] dark:text-[#9C9A92] dark:hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {/* Right Metadata Inspector */}
          {selected && (
            <aside className="lg:col-span-4 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-5 space-y-4 lg:sticky lg:top-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-medium text-[#141413] dark:text-[#F2F1EC]">Image Inspector</h2>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-xs text-[#63615B] hover:text-[#141413] dark:hover:text-[#F2F1EC]"
                >
                  Close
                </button>
              </div>

              <div className="aspect-[4/3] rounded-lg overflow-hidden bg-[#EFECE6] dark:bg-[#151714]">
                <img
                  src={selected.previewUrl}
                  alt={selected.alt_text || 'Selected store image'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">Dimensions & size</dt>
                  <dd className="font-mono tabular-nums">
                    {selected.width}×{selected.height} · {(selected.file_size / 1024).toFixed(1)} KB ({selected.format})
                  </dd>
                </div>
                <div>
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">SHA-256</dt>
                  <dd className="font-mono text-[11px] break-all mt-0.5">{selected.sha256}</dd>
                </div>
                <div>
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">Perceptual dHash</dt>
                  <dd className="font-mono text-[11px] mt-0.5">{selected.perceptual_hash}</dd>
                </div>
                <div>
                  <dt className="text-[#63615B] dark:text-[#9C9A92]">Source page</dt>
                  <dd className="mt-0.5">
                    <a
                      href={selected.source_page_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#4A5D4E] dark:text-[#8BA88E] hover:underline break-all inline-flex items-center gap-1"
                    >
                      <span>{selected.source_page_url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </dd>
                </div>
              </dl>

              <div className="pt-3 border-t border-[#E5E3DC] dark:border-[#2A2D28] space-y-2">
                <label htmlFor="inspector-rights" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC]">
                  Usage rights status
                </label>
                <select
                  id="inspector-rights"
                  value={selected.rights_status}
                  onChange={(e) => void handleUpdateRights(selected.image_id, e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
                >
                  <option value="permitted">Permitted for publication</option>
                  <option value="internal_review_only">Internal review only</option>
                  <option value="rights_unknown">Rights unknown</option>
                  <option value="restricted">Restricted (do not reuse)</option>
                </select>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
