import { auth } from '../lib/firebase/client';

export type ModerationReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';
export type ModerationActionType =
  | 'warn'
  | 'suspend'
  | 'restore'
  | 'dismiss_report'
  | 'resolve_report'
  | 'approve_appeal'
  | 'deny_appeal';

export interface AdminReportRecord {
  id: string;
  reporterUid: string;
  reportedUid: string;
  reason: string;
  explanation?: string;
  referenceType: 'user' | 'message' | 'community' | 'moment' | 'live_room';
  referenceId: string;
  status: ModerationReportStatus;
  resolutionNote?: string;
  resolvedBy?: string;
  createdAt?: string;
  resolvedAt?: string;
}

export interface ModerationAppealRecord {
  id: string;
  appellantUid: string;
  message: string;
  status: 'pending' | 'approved' | 'denied';
  resolutionNote?: string;
  reviewedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ModerationActionRecord {
  id: string;
  actorUid: string;
  targetUid: string;
  action: ModerationActionType;
  reason: string;
  note?: string;
  reportId?: string | null;
  appealId?: string | null;
  createdAt?: string;
}

export interface ModerationOverviewResponse {
  reports: AdminReportRecord[];
  appeals: ModerationAppealRecord[];
  actions: ModerationActionRecord[];
}

export class ModerationApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ModerationApiError';
    this.status = status;
  }
}

async function moderationFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new ModerationApiError('You must be signed in.', 401);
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
    const msg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed (${res.status}).`;
    throw new ModerationApiError(msg, res.status);
  }
  return data as unknown as T;
}

export async function checkPlatformAdminStatus(): Promise<boolean> {
  try {
    const data = await moderationFetch<{ isAdmin: boolean }>('/api/admin/moderation/status', {
      method: 'GET',
    });
    return Boolean(data.isAdmin);
  } catch {
    return false;
  }
}

export function fetchModerationOverview(status?: ModerationReportStatus | 'all'): Promise<ModerationOverviewResponse> {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return moderationFetch<ModerationOverviewResponse>(`/api/admin/moderation/overview${qs}`, {
    method: 'GET',
  });
}

export function updateModerationReport(
  reportId: string,
  payload: { status: ModerationReportStatus; resolutionNote?: string }
): Promise<{ ok: boolean; reportId: string; status: ModerationReportStatus }> {
  return moderationFetch(`/api/admin/moderation/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function performUserModerationAction(
  targetUid: string,
  payload: { action: 'warn' | 'suspend' | 'restore'; reason: string; note?: string; reportId?: string }
): Promise<{ ok: boolean; actionId: string; targetUid: string; action: string; accountStatus?: string }> {
  return moderationFetch(`/api/admin/moderation/users/${encodeURIComponent(targetUid)}/action`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function reviewModerationAppeal(
  appealId: string,
  payload: { status: 'approved' | 'denied'; resolutionNote?: string }
): Promise<{ ok: boolean; appealId: string; status: string }> {
  return moderationFetch(`/api/admin/moderation/appeals/${encodeURIComponent(appealId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchMyAppeals(): Promise<{ appeals: ModerationAppealRecord[] }> {
  return moderationFetch<{ appeals: ModerationAppealRecord[] }>('/api/moderation/appeals/mine', {
    method: 'GET',
  });
}

export function submitAccountAppeal(message: string): Promise<{ ok: boolean; appeal: ModerationAppealRecord }> {
  return moderationFetch('/api/moderation/appeals', {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}
