import React, { useEffect, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, Archive, CheckCircle2, AlertTriangle } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { CampaignRecord, ExportPreviewResponse, StoreListItem } from '../types/scout';

export function ExportCenterView() {
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [approvedStores, setApprovedStores] = useState<StoreListItem[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<ExportPreviewResponse | null>(null);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMetadata = async () => {
    const [cmpRes, storeRes, histRes] = await Promise.all([
      scoutApi.getCampaigns(),
      scoutApi.getStores({ status: 'verified' }),
      scoutApi.getExportHistory(),
    ]);
    setCampaigns(cmpRes.campaigns);
    setApprovedStores(storeRes.stores);
    setHistory(histRes.history);
  };

  const runDryRun = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await scoutApi.previewExport({
        approvedOnly: true,
        campaignId: selectedCampaignId || undefined,
        storeIds: selectedStoreIds.length ? selectedStoreIds : undefined,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dry-run validation failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMetadata().then(() => runDryRun());
  }, []);

  useEffect(() => {
    void runDryRun();
  }, [selectedCampaignId, selectedStoreIds]);

  const toggleStoreSelection = (id: string) => {
    setSelectedStoreIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleDownload = async (format: 'json' | 'csv' | 'zip') => {
    setDownloading(format);
    setError(null);
    try {
      const { blob, filename } = await scoutApi.downloadExport({
        format,
        approvedOnly: true,
        campaignId: selectedCampaignId || undefined,
        storeIds: selectedStoreIds.length ? selectedStoreIds : undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export download failed.');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            Localfit Export Center
          </h1>
          <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
            Exports verified stores strictly validated against the read-only Localfit Shop schema (Tranloc2009/fashion-map).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!preview?.valid || downloading !== null}
            onClick={() => void handleDownload('json')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] disabled:opacity-50 whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>{downloading === 'json' ? 'Exporting...' : 'Export JSON'}</span>
          </button>
          <button
            type="button"
            disabled={!preview?.valid || downloading !== null}
            onClick={() => void handleDownload('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg hover:bg-[#F3F1EC] dark:hover:bg-[#222521] disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{downloading === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            disabled={!preview?.valid || downloading !== null}
            onClick={() => void handleDownload('zip')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{downloading === 'zip' ? 'Packaging...' : 'Download Full Package (.zip)'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="text-xs text-[#B42318] dark:text-[#FCA5A5] bg-[#FEF3F2] dark:bg-[#3A1614] border border-[#FECDCA] dark:border-[#5C2320] rounded-lg px-4 py-3">
          {error}
        </div>
      )}

      {/* Scope Selection */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Export Scope</h2>
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92] mt-0.5">
              Approved stores only. Unverified records are automatically excluded.
            </p>
          </div>

          <div>
            <label htmlFor="export-campaign" className="block text-xs font-medium mb-1">
              Filter by Campaign (optional)
            </label>
            <select
              id="export-campaign"
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
            >
              <option value="">All campaigns</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.approved_count} approved)
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium">Select specific approved stores ({approvedStores.length} available)</span>
              {selectedStoreIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedStoreIds([])}
                  className="text-[11px] text-[#4A5D4E] dark:text-[#8BA88E] underline"
                >
                  Clear selection
                </button>
              )}
            </div>
            {approvedStores.length === 0 ? (
              <p className="text-xs text-[#63615B] dark:text-[#9C9A92] py-4 border border-dashed border-[#DCD9D0] dark:border-[#2E312C] rounded-lg text-center">
                No verified stores ready yet. Approve stores in Data Validation first.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg">
                {approvedStores.map((s) => (
                  <label
                    key={s.id}
                    className="flex items-center gap-3 px-3 py-2.5 text-xs hover:bg-[#F8F7F4] dark:hover:bg-[#1E201D] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedStoreIds.includes(s.id)}
                      onChange={() => toggleStoreSelection(s.id)}
                    />
                    <span className="font-medium truncate flex-1">{s.name}</span>
                    <span className="font-mono text-[11px] text-[#63615B] dark:text-[#9C9A92]">
                      {s.image_count} img
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Dry-Run Compatibility Report */}
        <section className="lg:col-span-7 bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">
                Dry-Run Localfit Schema Validation
              </h2>
              <p className="text-xs text-[#63615B] dark:text-[#9C9A92] mt-0.5">
                Validates exact Localfit Shop fields (categorySlug enum, lat/lng, address, photos) + lossless extended metadata.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void runDryRun()}
              className="px-3 py-1.5 text-xs font-medium border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg whitespace-nowrap"
            >
              {loading ? 'Checking...' : 'Run Dry Run'}
            </button>
          </div>

          {preview && (
            <>
              <div className="grid grid-cols-3 gap-4 py-3 border-y border-[#E5E3DC] dark:border-[#2A2D28] text-xs">
                <div>
                  <span className="text-[#63615B] dark:text-[#9C9A92]">Compatibility</span>
                  <p className={`mt-1 font-medium inline-flex items-center gap-1.5 ${preview.valid ? 'text-[#2B593F] dark:text-[#8BA88E]' : 'text-[#B54708] dark:text-[#FCD34D]'}`}>
                    {preview.valid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                    <span>{preview.valid ? 'Ready to export' : 'Action needed'}</span>
                  </p>
                </div>
                <div>
                  <span className="text-[#63615B] dark:text-[#9C9A92]">Eligible stores</span>
                  <p className="mt-1 text-base font-mono tabular-nums font-medium">{preview.stores.length}</p>
                </div>
                <div>
                  <span className="text-[#63615B] dark:text-[#9C9A92]">Packaged images</span>
                  <p className="mt-1 text-base font-mono tabular-nums font-medium">{preview.images.length}</p>
                </div>
              </div>

              {preview.issues.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#141413] dark:text-[#F2F1EC]">
                    Validation Notices ({preview.issues.length})
                  </p>
                  <div className="max-h-40 overflow-y-auto space-y-1.5 text-xs">
                    {preview.issues.map((issue, idx) => (
                      <div
                        key={`${issue.storeId}-${idx}`}
                        className="flex items-start justify-between gap-3 py-1.5 border-b border-[#E5E3DC] dark:border-[#2A2D28] last:border-0"
                      >
                        <div>
                          <span className="font-medium">{issue.storeName}</span>
                          <span className="text-[#63615B] dark:text-[#9C9A92]"> · {issue.field}: {issue.message}</span>
                        </div>
                        <span className={`font-mono uppercase text-[10px] shrink-0 ${issue.severity === 'error' ? 'text-[#B42318]' : 'text-[#B54708]'}`}>
                          {issue.severity}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-2">
                  JSON Preview (localfit-stores.json & manifest)
                </p>
                <pre className="p-4 rounded-lg bg-[#141413] text-[#E6E4DD] text-[11px] font-mono overflow-auto max-h-72 leading-relaxed">
                  {JSON.stringify(
                    {
                      manifest: preview.manifest,
                      stores: preview.stores.slice(0, 3),
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Export History */}
      <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Download className="w-4 h-4 text-[#4A5D4E] dark:text-[#8BA88E]" />
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Recent Export Packages</h2>
        </div>
        {history.length === 0 ? (
          <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">No export packages downloaded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E3DC] dark:border-[#2A2D28] text-[#63615B] dark:text-[#9C9A92]">
                  <th className="py-2 pr-4">Export ID</th>
                  <th className="py-2 pr-4">Format</th>
                  <th className="py-2 pr-4">Scope</th>
                  <th className="py-2 pr-4 text-right">Stores</th>
                  <th className="py-2 pr-4 text-right">Images</th>
                  <th className="py-2">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28]">
                {history.map((h) => (
                  <tr key={String(h.id)}>
                    <td className="py-2.5 pr-4 font-mono">{String(h.id)}</td>
                    <td className="py-2.5 pr-4 uppercase font-mono">{String(h.export_format)}</td>
                    <td className="py-2.5 pr-4">{String(h.scope)}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{String(h.store_count)}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{String(h.image_count)}</td>
                    <td className="py-2.5 font-mono text-[#63615B] dark:text-[#9C9A92]">{String(h.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
