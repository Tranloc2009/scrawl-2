import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, GitMerge, ShieldCheck, ExternalLink } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { DuplicateCandidateRecord, StoreListItem } from '../types/scout';

interface ValidationViewProps {
  onOpenStore: (storeId: string) => void;
}

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'pending', label: 'Pending' },
  { key: 'verified', label: 'Verified' },
  { key: 'needs_correction', label: 'Needs Correction' },
  { key: 'incomplete', label: 'Incomplete' },
  { key: 'duplicate', label: 'Duplicate Queue' },
  { key: 'rejected', label: 'Rejected' },
];

export function ValidationView({ onOpenStore }: ValidationViewProps) {
  const [activeTab, setActiveTab] = useState('pending');
  const [stores, setStores] = useState<StoreListItem[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateCandidateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [storesRes, dupRes] = await Promise.all([
        scoutApi.getStores({ status: activeTab === 'duplicate' ? '' : activeTab }),
        scoutApi.getDuplicates(),
      ]);
      setStores(storesRes.stores);
      setDuplicates(dupRes.duplicates);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load validation queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [activeTab]);

  const handleAction = async (
    storeId: string,
    payload: { verificationStatus?: string; verifyLocation?: boolean },
    msg: string
  ) => {
    setError(null);
    try {
      await scoutApi.updateStore(storeId, payload);
      setFeedback(msg);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleMerge = async (primaryId: string, duplicateId: string) => {
    setError(null);
    try {
      await scoutApi.mergeDuplicates(primaryId, duplicateId);
      setFeedback('Stores merged safely. All original source records and evidence were preserved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Merge failed.');
    }
  };

  const handleDismissDuplicate = async (dupId: string) => {
    try {
      await scoutApi.dismissDuplicate(dupId);
      setFeedback('Duplicate candidate dismissed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dismiss failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
          Data Validation & Duplicate Review
        </h1>
        <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
          Human-in-the-loop editorial governance. Records are never auto-verified merely from HTTP 200 reachability.
        </p>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFECE6] dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg w-fit">
        {STATUS_TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-[#262924] text-[#141413] dark:text-[#F2F1EC] shadow-xs'
                  : 'text-[#63615B] dark:text-[#9C9A92] hover:text-[#141413] dark:hover:text-[#F2F1EC]'
              }`}
            >
              {t.label}
              {t.key === 'duplicate' && duplicates.length > 0 ? ` (${duplicates.length})` : ''}
            </button>
          );
        })}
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
        <div className="h-64 rounded-xl bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />
      ) : activeTab === 'duplicate' ? (
        duplicates.length === 0 ? (
          <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-10 text-center text-sm text-[#63615B] dark:text-[#9C9A92]">
            No pending duplicate pairs require side-by-side review.
          </div>
        ) : (
          <div className="space-y-4">
            {duplicates.map((dup) => (
              <section
                key={dup.id}
                className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E3DC] dark:border-[#2A2D28]">
                  <div className="flex items-center gap-2 text-xs">
                    <GitMerge className="w-4 h-4 text-[#B54708] dark:text-[#FCD34D]" />
                    <span className="font-mono font-medium text-[#141413] dark:text-[#F2F1EC]">
                      {dup.similarity_score}% match
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#63615B] dark:text-[#9C9A92]">{dup.reasons.join(' · ')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDismissDuplicate(dup.id)}
                    className="text-xs text-[#63615B] hover:text-[#141413] dark:hover:text-[#F2F1EC] underline"
                  >
                    Not a duplicate
                  </button>
                </div>

                {/* Side-by-side comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2 text-xs">
                    <p className="text-[11px] font-mono text-[#63615B] dark:text-[#9C9A92]">Candidate A</p>
                    <h3 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">{dup.store_a_name}</h3>
                    <p className="text-[#63615B] dark:text-[#9C9A92]">{dup.store_a_address || 'Address unavailable'}</p>
                    <p className="font-mono text-[#63615B] dark:text-[#9C9A92]">{dup.store_a_website || 'No website'}</p>
                    <p className="font-mono">Completeness: {dup.store_a_completeness}% · Status: {dup.store_a_status}</p>
                    <div className="pt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleMerge(dup.store_a_id, dup.store_b_id)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg whitespace-nowrap"
                      >
                        Keep A & Merge B
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenStore(dup.store_a_id)}
                        className="px-3 py-1.5 text-xs border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
                      >
                        Inspect A
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs md:border-l md:border-[#E5E3DC] md:dark:border-[#2A2D28] md:pl-6">
                    <p className="text-[11px] font-mono text-[#63615B] dark:text-[#9C9A92]">Candidate B</p>
                    <h3 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">{dup.store_b_name}</h3>
                    <p className="text-[#63615B] dark:text-[#9C9A92]">{dup.store_b_address || 'Address unavailable'}</p>
                    <p className="font-mono text-[#63615B] dark:text-[#9C9A92]">{dup.store_b_website || 'No website'}</p>
                    <p className="font-mono">Completeness: {dup.store_b_completeness}% · Status: {dup.store_b_status}</p>
                    <div className="pt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleMerge(dup.store_b_id, dup.store_a_id)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg whitespace-nowrap"
                      >
                        Keep B & Merge A
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenStore(dup.store_b_id)}
                        className="px-3 py-1.5 text-xs border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg"
                      >
                        Inspect B
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ))}
          </div>
        )
      ) : stores.length === 0 ? (
        <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-10 text-center text-sm text-[#63615B] dark:text-[#9C9A92]">
          No stores in "{activeTab.replace(/_/g, ' ')}" status.
        </div>
      ) : (
        <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E3DC] dark:border-[#2A2D28] text-[11px] font-medium text-[#63615B] dark:text-[#9C9A92]">
                <th className="py-3 px-4">Store</th>
                <th className="py-3 px-4">Address & GPS</th>
                <th className="py-3 px-4 text-right">Completeness</th>
                <th className="py-3 px-4 text-right">Confidence</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] text-xs">
              {stores.map((s) => (
                <tr key={s.id} className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E201D]">
                  <td className="py-3.5 px-4">
                    <button
                      type="button"
                      onClick={() => onOpenStore(s.id)}
                      className="font-medium text-sm text-[#141413] dark:text-[#F2F1EC] hover:text-[#4A5D4E] dark:hover:text-[#8BA88E] text-left"
                    >
                      {s.name}
                    </button>
                    <div className="text-[11px] text-[#63615B] dark:text-[#9C9A92] mt-0.5 flex items-center gap-2">
                      <span className="capitalize">{s.primary_category?.replace(/-/g, ' ') || 'Unclassified'}</span>
                      <span>·</span>
                      <span>{s.image_count} img</span>
                      {s.website && (
                        <>
                          <span>·</span>
                          <a href={s.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[#4A5D4E] dark:text-[#8BA88E] hover:underline">
                            <span>{s.website_domain}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-[#63615B] dark:text-[#9C9A92]">
                    <div className="max-w-xs truncate">{s.full_address || 'Address unavailable'}</div>
                    <div className="font-mono text-[11px] mt-0.5">
                      {typeof s.latitude === 'number' && typeof s.longitude === 'number'
                        ? `${s.latitude.toFixed(4)}, ${s.longitude.toFixed(4)}`
                        : 'No coordinates'}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">{s.completeness_overall}%</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">{s.verification_confidence}/100</td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, { verifyLocation: true }, `Location verified for ${s.name}`)}
                        aria-label={`Verify location for ${s.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-[#DCD9D0] dark:border-[#2E312C] rounded-md hover:bg-[#F3F1EC] dark:hover:bg-[#222521] whitespace-nowrap"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Verify Loc</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, { verificationStatus: 'verified' }, `Approved ${s.name}`)}
                        aria-label={`Approve ${s.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-md whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(s.id, { verificationStatus: 'rejected' }, `Rejected ${s.name}`)}
                        aria-label={`Reject ${s.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#B42318] dark:text-[#FCA5A5] border border-[#DCD9D0] dark:border-[#2E312C] rounded-md hover:bg-[#FEF3F2] dark:hover:bg-[#3A1614] whitespace-nowrap"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
