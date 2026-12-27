import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import { deleteObject, ref } from 'firebase/storage';
import { auth, storage } from '../lib/firebase/client';
import type {
  AccountDeletionJob,
  DataExportCategoryId,
  DataExportFormat,
  DataExportJob,
  OwnedCommunityBlocker,
} from '../types/domain';

export class PrivacyApiError extends Error {
  status: number;
  code: string;
  payload: Record<string, unknown>;

  constructor(message: string, status: number, code = '', payload: Record<string, unknown> = {}) {
    super(message);
    this.name = 'PrivacyApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export interface PrivacySummaryResponse {
  recentAuthValid: boolean;
  authTime: number;
  ownedCommunities: OwnedCommunityBlocker[];
  exportCount: number;
  activeExportCount: number;
  latestDeletionJob: AccountDeletionJob | null;
}

export interface DeletionStatusResponse {
  recentAuthValid: boolean;
  ownedCommunities: OwnedCommunityBlocker[];
  job: AccountDeletionJob | null;
}

export interface DeletionActionResult {
  job: AccountDeletionJob;
  storagePathsToDelete: string[];
  readyForAuthDeletion: boolean;
  error?: string;
}

async function privacyFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new PrivacyApiError('You must be signed in to access privacy controls.', 401, 'UNAUTHENTICATED');
  }

  const doRequest = async (forceRefresh: boolean) => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init?.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(path, { ...init, headers });
  };

  let res = await doRequest(false);
  if (res.status === 401) {
    res = await doRequest(true);
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed (${res.status}).`;
    const code = typeof data.code === 'string' ? data.code : '';
    throw new PrivacyApiError(message, res.status, code, data);
  }

  return data as unknown as T;
}

export function fetchPrivacySummary(): Promise<PrivacySummaryResponse> {
  return privacyFetch<PrivacySummaryResponse>('/api/privacy/summary', { method: 'GET' });
}

export function fetchExportHistory(): Promise<{ exports: DataExportJob[] }> {
  return privacyFetch<{ exports: DataExportJob[] }>('/api/privacy/exports', { method: 'GET' });
}

export function createDataExport(payload: {
  selectedCategories: DataExportCategoryId[];
  format: DataExportFormat;
}): Promise<{ job: DataExportJob }> {
  return privacyFetch<{ job: DataExportJob }>('/api/privacy/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteOrCancelExport(jobId: string): Promise<{ ok: boolean; id: string }> {
  return privacyFetch<{ ok: boolean; id: string }>(
    `/api/privacy/exports/${encodeURIComponent(jobId)}`,
    { method: 'DELETE' }
  );
}

/**
 * Downloads an authorized export archive via fetch + Bearer token and saves it as a Blob
 * without using window.open or exposing ID tokens in query strings.
 */
export async function downloadExportArchive(job: DataExportJob): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new PrivacyApiError('You must be signed in to download your export.', 401);
  }
  if (!job.downloadToken) {
    throw new PrivacyApiError('Download link is no longer available. Request a new export.', 410);
  }

  const token = await user.getIdToken();
  const url = `/api/privacy/exports/${encodeURIComponent(job.id)}/download?token=${encodeURIComponent(
    job.downloadToken
  )}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new PrivacyApiError(
      errPayload.error || `Download failed (${res.status}).`,
      res.status
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const nameMatch = /filename="([^"]+)"/.exec(disposition);
  const ext = job.format === 'json' ? 'json' : job.format === 'html' ? 'html' : 'zip';
  const fileName = nameMatch?.[1] || `riven-export-${job.id}.${ext}`;

  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export function fetchDeletionStatus(): Promise<DeletionStatusResponse> {
  return privacyFetch<DeletionStatusResponse>('/api/privacy/deletion/status', { method: 'GET' });
}

export function requestAccountDeletion(confirmationText: string): Promise<DeletionActionResult> {
  return privacyFetch<DeletionActionResult>('/api/privacy/deletion/request', {
    method: 'POST',
    body: JSON.stringify({ confirmationText }),
  });
}

export function retryAccountDeletion(jobId: string): Promise<DeletionActionResult> {
  return privacyFetch<DeletionActionResult>(
    `/api/privacy/deletion/${encodeURIComponent(jobId)}/retry`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export function getCurrentAuthProviderKind(): 'google' | 'password' {
  const user = auth.currentUser;
  if (!user) return 'password';
  const hasGoogle = user.providerData?.some((p) => p.providerId === 'google.com');
  return hasGoogle ? 'google' : 'password';
}

export async function reauthenticateCurrentUser(options: {
  method: 'google' | 'password';
  password?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No active session found. Please sign in again.');
  }

  if (options.method === 'google') {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    if (user.email) {
      provider.setCustomParameters({ prompt: 'select_account', login_hint: user.email });
    }
    await reauthenticateWithPopup(user, provider);
  } else {
    if (!user.email) {
      throw new Error('Your account does not have an email address for password verification.');
    }
    if (!options.password) {
      throw new Error('Enter your current password to verify your identity.');
    }
    const credential = EmailAuthProvider.credential(user.email, options.password);
    await reauthenticateWithCredential(user, credential);
  }

  // Refresh ID token so server receives updated auth_time claim immediately
  await user.getIdToken(true);
}

export async function deleteOwnerStoragePaths(
  paths: string[]
): Promise<{ deleted: number; failed: number }> {
  let deleted = 0;
  let failed = 0;
  const uniquePaths = Array.from(new Set(paths.filter((p) => p && p.trim())));
  for (const path of uniquePaths) {
    try {
      await deleteObject(ref(storage, path));
      deleted += 1;
    } catch {
      failed += 1;
    }
  }
  return { deleted, failed };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatIsoDateTime(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) {
      return new Date(ms).toLocaleString();
    }
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    try {
      return (value as { toDate: () => Date }).toDate().toLocaleString();
    } catch {
      return '—';
    }
  }
  return '—';
}
