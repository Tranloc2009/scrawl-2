import type {
  AuthStatus,
  AuthUser,
  CampaignRecord,
  DuplicateCandidateRecord,
  ExportPreviewResponse,
  OverviewResponse,
  StoreDetailResponse,
  StoreImageRecord,
  StoreListItem,
  SystemMonitorResponse,
} from '../types/scout';

// Token strictly kept in JS memory (never written to localStorage or sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) msg = errBody.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const scoutApi = {
  getAuthStatus: () => apiFetch<AuthStatus>('/auth/status'),
  claimAdmin: (body: { email: string; displayName: string; password: string }) =>
    apiFetch<{ user: AuthUser; token: string; expiresAt: string }>('/auth/claim', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    apiFetch<{ user: AuthUser; token: string; expiresAt: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' }),

  getTaxonomy: () =>
    apiFetch<{ categories: Array<{ slug: string; name: string; localfitSlug: string }> }>('/taxonomy'),

  getOverview: () => apiFetch<OverviewResponse>('/overview'),

  getCampaigns: () => apiFetch<{ campaigns: CampaignRecord[] }>('/campaigns'),
  createCampaign: (body: Record<string, unknown>) =>
    apiFetch<{ id: string; jobId: string | null }>('/campaigns', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCampaign: (id: string, body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean }>(`/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  campaignAction: (id: string, action: 'run' | 'pause' | 'resume' | 'stop' | 'restart') =>
    apiFetch<{ ok: boolean; jobId: string | null }>(`/campaigns/${encodeURIComponent(id)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  deleteCampaign: (id: string) =>
    apiFetch<{ ok: boolean }>(`/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getStores: (filters?: Record<string, string>) => {
    const qs = new URLSearchParams();
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v) qs.set(k, v);
      }
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ stores: StoreListItem[]; facets: { countries: string[]; cities: string[] } }>(
      `/stores${suffix}`
    );
  },
  getStoreDetail: (id: string) => apiFetch<StoreDetailResponse>(`/stores/${encodeURIComponent(id)}`),
  getLocalfitStatus: () => apiFetch<{ configured: boolean; connected: boolean }>('/localfit/status'),
  sendLocalfitBatch: (storeIds: string[]) => apiFetch<{ results: Array<
    { storeId: string } & ({ ok: true; status: string; reviewUrl: string } | { ok: false; error: string })
  > }>('/localfit/batch', { method: 'POST', body: JSON.stringify({ storeIds }) }),
  sendLocalfitDraft: (id: string, locationId: string) =>
    apiFetch<{ id: string; status: 'draft' | 'published'; reviewUrl: string }>(`/stores/${encodeURIComponent(id)}/localfit-draft`, {
      method: 'POST',
      body: JSON.stringify({ locationId }),
    }),
  updateStore: (id: string, body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean }>(`/stores/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  recrawlStore: (id: string) =>
    apiFetch<{ ok: boolean; jobId: string }>(`/stores/${encodeURIComponent(id)}/recrawl`, {
      method: 'POST',
    }),
  crawlDirectUrl: (body: { url: string; name?: string; country?: string; city?: string }) =>
    apiFetch<{ storeId: string; jobId: string }>('/stores/crawl-url', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getImages: (filters?: Record<string, string>) => {
    const qs = new URLSearchParams();
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v) qs.set(k, v);
      }
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ images: StoreImageRecord[] }>(`/images${suffix}`);
  },
  updateImage: (imageId: string, body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean }>(`/images/${encodeURIComponent(imageId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteImage: (imageId: string) =>
    apiFetch<{ ok: boolean }>(`/images/${encodeURIComponent(imageId)}`, { method: 'DELETE' }),

  getDuplicates: () => apiFetch<{ duplicates: DuplicateCandidateRecord[] }>('/duplicates'),
  mergeDuplicates: (primaryStoreId: string, duplicateStoreId: string) =>
    apiFetch<{ ok: boolean }>('/duplicates/merge', {
      method: 'POST',
      body: JSON.stringify({ primaryStoreId, duplicateStoreId }),
    }),
  dismissDuplicate: (id: string) =>
    apiFetch<{ ok: boolean }>(`/duplicates/${encodeURIComponent(id)}/dismiss`, { method: 'POST' }),

  previewExport: (body: { storeIds?: string[]; campaignId?: string; approvedOnly?: boolean }) =>
    apiFetch<ExportPreviewResponse>('/export/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getExportHistory: () =>
    apiFetch<{ history: Array<Record<string, unknown>> }>('/export/history'),
  downloadExport: async (body: {
    format: 'json' | 'csv' | 'zip';
    storeIds?: string[];
    campaignId?: string;
    approvedOnly?: boolean;
  }): Promise<{ blob: Blob; filename: string }> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch('/api/export/download', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({ error: 'Export failed' }))) as { error?: string };
      throw new Error(err.error || 'Export download failed');
    }
    const disp = res.headers.get('content-disposition') || '';
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : `localfit-export.${body.format}`;
    return { blob: await res.blob(), filename };
  },

  getSystemMonitor: () => apiFetch<SystemMonitorResponse>('/system/monitor'),
  createBackup: () =>
    apiFetch<{ filename: string; sizeBytes: number; createdAt: string }>('/system/backup', {
      method: 'POST',
    }),
  verifyBackup: (filename: string) =>
    apiFetch<{ valid: boolean; storeCount: number; campaignCount: number }>('/system/backup/verify', {
      method: 'POST',
      body: JSON.stringify({ filename }),
    }),
};
