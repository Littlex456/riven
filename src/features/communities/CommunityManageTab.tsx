import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Flag,
  Link2,
  Shield,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { EmptyState } from '../../components/feedback/EmptyState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import {
  fetchCommunityAuditLogs,
  fetchCommunityCategories,
  fetchCommunityJoinRequests,
  fetchCommunityReports,
  reviewCommunityJoinRequest,
  updateCommunityReportStatus,
  updateCommunityViaApi,
} from '../../services/communityService';
import {
  createInvitationLink,
  listMyInvitations,
  revokeInvitation,
} from '../../services/discoveryService';
import { dispatchNotification } from '../../services/notificationService';
import type {
  Community,
  CommunityAuditLog,
  CommunityCategoryRecord,
  CommunityJoinRequest,
  Invitation,
  ReportRecord,
} from '../../types/domain';
import { DEFAULT_COMMUNITY_CATEGORIES } from '../../constants/communityCategories';

export interface CommunityManageTabProps {
  community: Community;
  canAdmin: boolean;
  onUpdated: () => Promise<void>;
}

function formatDate(value: unknown): string {
  if (!value) return 'Just now';
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? value : new Date(t).toLocaleString();
  }
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return new Date((value as { toMillis: () => number }).toMillis()).toLocaleString();
  }
  return 'Recent';
}

export function CommunityManageTab({
  community,
  canAdmin,
  onUpdated,
}: CommunityManageTabProps) {
  const { user, profile } = useFirebase();
  const uid = user?.uid ?? '';

  const [categories, setCategories] = useState<CommunityCategoryRecord[]>(() => [
    ...DEFAULT_COMMUNITY_CATEGORIES,
  ]);
  const [requests, setRequests] = useState<CommunityJoinRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<CommunityAuditLog[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Settings form state
  const [name, setName] = useState(community.name);
  const [description, setDescription] = useState(community.description);
  const [category, setCategory] = useState(community.category);
  const [visibility, setVisibility] = useState<'public' | 'private'>(community.visibility);
  const [imageUrl, setImageUrl] = useState(community.imageUrl || '');
  const [bannerUrl, setBannerUrl] = useState(community.bannerUrl || '');
  const [topicsText, setTopicsText] = useState((community.secondaryTopics ?? []).join(', '));
  const [tagsText, setTagsText] = useState((community.tags ?? []).join(', '));
  const [rulesText, setRulesText] = useState((community.rules ?? []).join('\n'));
  const [requireRulesAck, setRequireRulesAck] = useState(Boolean(community.requireRulesAck));
  const [savingSettings, setSavingSettings] = useState(false);

  // Invites state
  const [maxUses, setMaxUses] = useState(10);
  const [expiryHours, setExpiryHours] = useState(168);
  const [recipientUid, setRecipientUid] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdShareUrl, setCreatedShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setName(community.name);
    setDescription(community.description);
    setCategory(community.category);
    setVisibility(community.visibility);
    setImageUrl(community.imageUrl || '');
    setBannerUrl(community.bannerUrl || '');
    setTopicsText((community.secondaryTopics ?? []).join(', '));
    setTagsText((community.tags ?? []).join(', '));
    setRulesText((community.rules ?? []).join('\n'));
    setRequireRulesAck(Boolean(community.requireRulesAck));
  }, [community]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, reqRes, logRes, repRes, invRes] = await Promise.allSettled([
        fetchCommunityCategories(),
        fetchCommunityJoinRequests(community.id),
        fetchCommunityAuditLogs(community.id),
        fetchCommunityReports(community.id),
        uid ? listMyInvitations(uid) : Promise.resolve([]),
      ]);
      if (catRes.status === 'fulfilled' && catRes.value.categories.length > 0) {
        setCategories(catRes.value.categories);
      }
      if (reqRes.status === 'fulfilled') setRequests(reqRes.value.requests);
      if (logRes.status === 'fulfilled') setAuditLogs(logRes.value.logs);
      if (repRes.status === 'fulfilled') setReports(repRes.value.reports);
      if (invRes.status === 'fulfilled') {
        setInvitations(invRes.value.filter((i) => i.type === 'community' && i.targetId === community.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load management data.');
    } finally {
      setLoading(false);
    }
  }, [community.id, uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      await updateCommunityViaApi(community.id, {
        name: name.trim(),
        description: description.trim(),
        category,
        visibility,
        imageUrl: imageUrl.trim(),
        bannerUrl: bannerUrl.trim(),
        secondaryTopics: topicsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 6),
        tags: tagsText.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 10),
        rules: rulesText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 15),
        requireRulesAck,
      });
      setNotice('Community settings saved.');
      await Promise.all([onUpdated(), loadData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update community settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleReviewRequest = async (requesterUid: string, decision: 'approved' | 'rejected') => {
    setError(null);
    setNotice(null);
    try {
      await reviewCommunityJoinRequest(community.id, requesterUid, decision);
      setNotice(decision === 'approved' ? 'Join request approved.' : 'Join request declined.');
      await Promise.all([onUpdated(), loadData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review request.');
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setCreatingInvite(true);
    setError(null);
    setCreatedShareUrl(null);
    setCopied(false);
    const trimmedRecipient = recipientUid.trim();
    try {
      const created = await createInvitationLink({
        creatorUid: uid,
        type: 'community',
        targetId: community.id,
        targetLabel: community.name,
        recipientUid: trimmedRecipient || undefined,
        maxUses: trimmedRecipient ? 1 : maxUses,
        expiresInHours: expiryHours,
      });
      const fullUrl = `${window.location.origin}${created.sharePath}`;
      setCreatedShareUrl(fullUrl);
      if (trimmedRecipient) {
        void dispatchNotification({
          recipientUid: trimmedRecipient,
          senderUid: uid,
          type: 'community_invite',
          title: `Invitation to join ${community.name}`,
          body: `${profile?.displayName || 'A moderator'} invited you to ${community.name}. Open the shared invite link to accept.`,
          referenceId: community.id,
        });
      }
      setRecipientUid('');
      setNotice('Invitation created. Copy the link below while it is visible.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create invitation.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    setError(null);
    try {
      await revokeInvitation(invitationId);
      setNotice('Invitation revoked.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invitation.');
    }
  };

  const handleCopyUrl = async () => {
    if (!createdShareUrl) return;
    try {
      await navigator.clipboard.writeText(createdShareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in frame
    }
  };

  const handleReportStatus = async (reportId: string, status: 'open' | 'reviewing' | 'resolved') => {
    setError(null);
    try {
      await updateCommunityReportStatus(community.id, reportId, status);
      setNotice(`Report marked ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report status.');
    }
  };

  if (loading) {
    return <LoadingState label="Loading management console..." />;
  }

  const pendingRequests = requests.filter((r) => r.status === 'pending');

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <div
          role="alert"
          className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
        >
          {notice}
        </div>
      )}

      {/* Join Requests Queue */}
      <Surface className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
            Join requests ({pendingRequests.length})
          </h3>
          <Button variant="ghost" size="sm" onClick={() => void loadData()}>
            Refresh
          </Button>
        </div>
        {pendingRequests.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)]">No pending join requests.</p>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {pendingRequests.map((req) => (
              <li key={req.requesterUid} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                    {req.displayName} <span className="font-mono text-xs text-[var(--riven-text-muted)]">@{req.username}</span>
                  </p>
                  {req.message && (
                    <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">{req.message}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<UserCheck className="size-3.5" />}
                    onClick={() => void handleReviewRequest(req.requesterUid, 'approved')}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<UserX className="size-3.5" />}
                    onClick={() => void handleReviewRequest(req.requesterUid, 'rejected')}
                  >
                    Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Surface>

      {/* Invitations */}
      <Surface className="flex flex-col gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
            Community invitations
          </h3>
          <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
            Create shareable invite links or restrict a single-use invite to a specific RIVEN user ID.
          </p>
        </div>
        <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            label="Max uses"
            type="number"
            min={1}
            max={1000}
            value={maxUses}
            disabled={Boolean(recipientUid.trim())}
            onChange={(e) => setMaxUses(Math.max(1, Number(e.target.value) || 1))}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">Expires</label>
            <select
              value={expiryHours}
              onChange={(e) => setExpiryHours(Number(e.target.value))}
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value={24}>24 hours</option>
              <option value={72}>3 days</option>
              <option value={168}>7 days</option>
              <option value={720}>30 days</option>
            </select>
          </div>
          <Input
            label="Direct recipient UID (optional)"
            value={recipientUid}
            onChange={(e) => setRecipientUid(e.target.value)}
            placeholder="Restrict to one account"
          />
          <div className="sm:col-span-3 flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={creatingInvite}
              leftIcon={<Link2 className="size-3.5" />}
            >
              Generate invite link
            </Button>
          </div>
        </form>

        {createdShareUrl && (
          <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] flex flex-col gap-2">
            <p className="text-xs font-medium text-[var(--riven-text-primary)]">
              Copy this link now (the secret token is not stored after creation):
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono break-all bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] rounded-[var(--riven-radius-sm)] px-2.5 py-1.5 text-[var(--riven-text-primary)]">
                {createdShareUrl}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleCopyUrl()}
                leftIcon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        {invitations.length > 0 && (
          <ul className="divide-y divide-[var(--riven-border)]">
            {invitations.map((inv) => (
              <li key={inv.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 font-mono text-[var(--riven-text-muted)] truncate">
                  {inv.id} · {inv.usageCount}/{inv.maxUses} uses · {inv.revoked ? 'Revoked' : 'Active'}
                </div>
                {!inv.revoked && (
                  <Button variant="ghost" size="sm" onClick={() => void handleRevokeInvite(inv.id)}>
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Surface>

      {/* Settings Editor (Admins & Owner) */}
      {canAdmin && (
        <Surface className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Shield className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Community settings
            </h3>
          </div>
          <form onSubmit={handleSaveSettings} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-[var(--riven-text-primary)]">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[var(--riven-text-primary)]">Visibility</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
                className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
              >
                <option value="public">Public (discoverable)</option>
                <option value="private">Private (approval or invite required)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[var(--riven-text-primary)]">Description</label>
              <textarea
                rows={3}
                maxLength={600}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Icon URL" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." />
              <Input label="Banner URL" value={bannerUrl} onChange={(e) => setBannerUrl(e.target.value)} placeholder="https://..." />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Secondary topics (comma-separated)" value={topicsText} onChange={(e) => setTopicsText(e.target.value)} />
              <Input label="Tags (comma-separated)" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[var(--riven-text-primary)]">Rules (one per line)</label>
              <textarea
                rows={4}
                value={rulesText}
                onChange={(e) => setRulesText(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[var(--riven-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={requireRulesAck}
                onChange={(e) => setRequireRulesAck(e.target.checked)}
                className="accent-[var(--riven-accent)]"
              />
              Require members to acknowledge rules before posting
            </label>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="md" loading={savingSettings}>
                Save changes
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Community Reports */}
      <Surface className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Flag className="size-4 text-[var(--riven-text-secondary)]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
            Community reports ({reports.length})
          </h3>
        </div>
        {reports.length === 0 ? (
          <EmptyState
            icon={<Flag className="size-4" />}
            title="No community reports"
            description="Reports submitted against posts or members in this community will appear here."
          />
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {reports.map((rep) => (
              <li key={rep.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--riven-text-primary)]">
                    {rep.reason} · <span className="font-mono text-[var(--riven-text-muted)]">{rep.status}</span>
                  </p>
                  {rep.explanation && (
                    <p className="text-[var(--riven-text-secondary)] mt-0.5">{rep.explanation}</p>
                  )}
                </div>
                <select
                  value={rep.status}
                  onChange={(e) =>
                    void handleReportStatus(rep.id, e.target.value as 'open' | 'reviewing' | 'resolved')
                  }
                  aria-label="Update report status"
                  className="min-h-[34px] px-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)] shrink-0"
                >
                  <option value="open">Open</option>
                  <option value="reviewing">Reviewing</option>
                  <option value="resolved">Resolved</option>
                </select>
              </li>
            ))}
          </ul>
        )}
      </Surface>

      {/* Audit Log */}
      <Surface className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
          Moderation audit log ({auditLogs.length})
        </h3>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)]">No moderation actions recorded yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {auditLogs.slice(0, 25).map((log) => (
              <li key={log.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                <div className="min-w-0">
                  <span className="font-mono font-medium text-[var(--riven-text-primary)]">{log.action}</span>
                  <span className="text-[var(--riven-text-muted)]"> by {log.actorRole}</span>
                  {log.detail && (
                    <span className="text-[var(--riven-text-secondary)]"> — {log.detail}</span>
                  )}
                </div>
                <span className="text-[var(--riven-text-muted)] font-mono shrink-0">
                  {formatDate(log.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Surface>
    </div>
  );
}
