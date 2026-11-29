import React, { useEffect, useState } from 'react';
import { RefreshCw, HardDrive, ShieldCheck } from 'lucide-react';
import { scoutApi } from '../services/api';
import type { SystemMonitorResponse } from '../types/scout';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SystemMonitorView() {
  const [data, setData] = useState<SystemMonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await scoutApi.getSystemMonitor();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch system metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, []);

  const handleBackup = async () => {
    setBackingUp(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await scoutApi.createBackup();
      setFeedback(`SQLite backup created: ${res.filename} (${formatBytes(res.sizeBytes)})`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleVerifyBackup = async (filename: string) => {
    setError(null);
    try {
      const res = await scoutApi.verifyBackup(filename);
      setFeedback(
        res.valid
          ? `Backup ${filename} passed SQLite integrity_check (${res.storeCount} stores, ${res.campaignCount} campaigns).`
          : `Backup ${filename} failed integrity check.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  if (loading && !data) {
    return <div className="h-96 rounded-xl bg-[#ECEAE4] dark:bg-[#1E201D] animate-pulse" />;
  }

  if (!data) {
    return (
      <div className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-8">
        <p className="text-sm text-[#B42318]">{error || 'Unable to load system monitor.'}</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            System Monitor
          </h1>
          <p className="mt-1 text-sm text-[#63615B] dark:text-[#9C9A92]">
            Real-time runtime metrics, SQLite WAL storage, crawler job queue, source adapters, and online backups.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#191B18] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={backingUp}
            onClick={() => void handleBackup()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] rounded-lg disabled:opacity-60 whitespace-nowrap"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>{backingUp ? 'Backing up...' : 'Create SQLite Backup'}</span>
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

      {/* Runtime Health Matrix */}
      <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl overflow-hidden">
        <div className="grid grid-cols-2 md:grid-cols-5 divide-x divide-y divide-[#E5E3DC] dark:divide-[#2A2D28]">
          {[
            { label: 'Server status', val: `${data.serverStatus} (${data.uptimeSeconds}s)` },
            { label: 'Worker status', val: data.workerStatus },
            { label: 'Scheduler status', val: data.schedulerStatus },
            { label: 'SQLite DB size', val: formatBytes(data.databaseSizeBytes) },
            { label: 'Image storage usage', val: formatBytes(data.storageUsageBytes) },
            { label: 'Queue length', val: String(data.queueLength) },
            { label: 'Active jobs', val: String(data.activeJobs) },
            { label: 'Requests / minute', val: String(data.requestsPerMinute) },
            { label: 'Last successful crawl', val: data.lastSuccessfulCrawlAt ? data.lastSuccessfulCrawlAt.slice(0, 19).replace('T', ' ') : 'None yet' },
            { label: 'Last backup', val: data.lastBackupAt ? data.lastBackupAt.slice(0, 19).replace('T', ' ') : 'None yet' },
          ].map((m) => (
            <div key={m.label} className="p-4">
              <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92]">{m.label}</p>
              <p className="mt-1.5 text-sm font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC] capitalize">
                {m.val}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Discovery Source Adapters & Backups */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Discovery Source Adapters</h2>
          <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] text-xs">
            {data.adapters.map((a) => (
              <div key={a.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-[#141413] dark:text-[#F2F1EC]">{a.name}</p>
                  <p className="font-mono text-[11px] text-[#63615B] dark:text-[#9C9A92]">{a.id}</p>
                </div>
                <span className={`font-medium ${a.available ? 'text-[#2B593F] dark:text-[#8BA88E]' : 'text-[#63615B] dark:text-[#9C9A92]'}`}>
                  {a.available ? 'Active' : 'Optional API key unset'}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">SQLite Backups ({data.backups.length})</h2>
          {data.backups.length === 0 ? (
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">No backups stored yet. Click "Create SQLite Backup" to capture a consistent WAL snapshot.</p>
          ) : (
            <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] text-xs">
              {data.backups.slice(0, 8).map((b) => (
                <div key={b.filename} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono truncate">{b.filename}</p>
                    <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92] font-mono">
                      {formatBytes(b.sizeBytes)} · {b.createdAt.slice(0, 19).replace('T', ' ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleVerifyBackup(b.filename)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#4A5D4E] dark:text-[#8BA88E] border border-[#DCD9D0] dark:border-[#2E312C] rounded-md whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>Verify Integrity</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Jobs & Error Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Recent Crawl Jobs</h2>
          {data.recentJobs.length === 0 ? (
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">No jobs executed yet.</p>
          ) : (
            <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] text-xs">
              {data.recentJobs.slice(0, 12).map((j) => (
                <div key={j.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[#141413] dark:text-[#F2F1EC]">
                      {j.job_type} · {j.id}
                    </p>
                    {j.target_url && (
                      <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92] truncate">{j.target_url}</p>
                    )}
                    {j.error_message && (
                      <p className="text-[11px] text-[#B42318] dark:text-[#FCA5A5] mt-0.5">{j.error_message}</p>
                    )}
                  </div>
                  <span className="font-mono capitalize shrink-0 text-[#4A5D4E] dark:text-[#8BA88E]">
                    {j.status} ({j.attempts}/{j.max_attempts})
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-medium text-[#141413] dark:text-[#F2F1EC]">Error & Warning Logs</h2>
          {data.errorLogs.length === 0 ? (
            <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">No errors or warnings logged.</p>
          ) : (
            <div className="divide-y divide-[#E5E3DC] dark:divide-[#2A2D28] text-xs max-h-80 overflow-y-auto">
              {data.errorLogs.map((l) => (
                <div key={l.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className={l.level === 'error' ? 'text-[#B42318] dark:text-[#FCA5A5]' : 'text-[#B54708] dark:text-[#FCD34D]'}>
                      {l.level.toUpperCase()} · {l.component}
                    </span>
                    <span className="text-[#63615B] dark:text-[#9C9A92]">{l.created_at}</span>
                  </div>
                  <p className="text-[#141413] dark:text-[#F2F1EC]">{l.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
