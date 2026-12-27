import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Brain,
  Clock,
  Database,
  Download,
  ExternalLink,
  Info,
  KeyRound,
  LayoutGrid,
  Loader2,
  LogOut,
  MessageSquare,
  Search,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { Toggle } from '../../components/ui/Toggle';
import {
  PRIVACY_EXPLANATIONS,
  RIVEN_DATA_INVENTORY,
} from '../../constants/dataInventory';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import { logoutUser, requestPasswordReset } from '../../services/authService';
import {
  fetchMyCommunities,
  setCommunityRecommendationPref,
} from '../../services/communityService';
import { listMyBlocks, unblockUserAccount } from '../../services/discoveryService';
import { saveUserPrivacySettings } from '../../services/identityService';
import {
  deleteAiConversation,
  subscribeAiConversations,
} from '../../services/intelligenceService';
import {
  deleteMemoryRecord,
  editMemoryRecord,
  reviewMemoryRecord,
  subscribePersonalMemories,
} from '../../services/memoryService';
import {
  deleteMoment,
  fetchMomentsFeed,
  formatMomentTimeRemaining,
} from '../../services/momentService';
import { signOutAllAccounts } from '../../services/multiAccountService';
import {
  listRegisteredDevices,
  revokeRegisteredDevice,
} from '../../services/notificationService';
import {
  fetchPrivacySummary,
  type PrivacySummaryResponse,
} from '../../services/privacyService';
import { DataExportSection } from './DataExportSection';
import { AccountDeletionSection } from './AccountDeletionSection';
import type {
  AiConversationRecord,
  BlockRecord,
  CallPermission,
  CommunityDiscoveryCard,
  FirstMessageMode,
  MemoryRecord,
  MessagePermission,
  MomentFeedItem,
  OnlineVisibility,
  PrivacyExplanationItem,
  ProfileVisibility,
  UserDeviceRecord,
} from '../../types/domain';

type DashboardSectionId =
  | 'overview'
  | 'profile'
  | 'messaging'
  | 'moments'
  | 'communities'
  | 'ai'
  | 'security'
  | 'export'
  | 'deletion';

const NAV_ITEMS: ReadonlyArray<{
  id: DashboardSectionId;
  label: string;
  icon: typeof LayoutGrid;
  danger?: boolean;
}> = [
  { id: 'overview', label: 'Overview & Data', icon: LayoutGrid },
  { id: 'profile', label: 'Profile Privacy', icon: UserCheck },
  { id: 'messaging', label: 'Messaging', icon: MessageSquare },
  { id: 'moments', label: 'Moments', icon: Clock },
  { id: 'communities', label: 'Communities', icon: Users },
  { id: 'ai', label: 'AI & Memory', icon: Brain },
  { id: 'security', label: 'Account Security', icon: KeyRound },
  { id: 'export', label: 'Data Export', icon: Download },
  { id: 'deletion', label: 'Delete Account', icon: Trash2, danger: true },
];

function ExplanationCards({ ids }: { ids: string[] }) {
  const items = PRIVACY_EXPLANATIONS.filter((e) => ids.includes(e.id));
  if (items.length === 0) return null;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {items.map((item: PrivacyExplanationItem) => (
        <div
          key={item.id}
          className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/70 flex flex-col gap-1.5"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--riven-text-primary)]">
            <Info className="size-3.5 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
            <span>{item.title}</span>
          </div>
          <p className="text-[11px] text-[var(--riven-text-secondary)] leading-snug">
            <span className="font-semibold text-[var(--riven-text-primary)]">Controls:</span>{' '}
            {item.controls}
          </p>
          <p className="text-[11px] text-[var(--riven-text-secondary)] leading-snug">
            <span className="font-semibold text-[var(--riven-text-primary)]">Who can see:</span>{' '}
            {item.whoCanSee}
          </p>
          <p className="text-[11px] text-[var(--riven-text-secondary)] leading-snug">
            <span className="font-semibold text-[var(--riven-text-primary)]">Scope:</span>{' '}
            {item.contentScope}
          </p>
          <p className="text-[11px] text-[var(--riven-text-muted)] leading-snug">
            <span className="font-semibold text-[var(--riven-text-secondary)]">Limitations:</span>{' '}
            {item.limitations}
          </p>
        </div>
      ))}
    </div>
  );
}

export function PrivacyDashboardPage() {
  useDocumentTitle('Privacy Dashboard');
  const { user, profile, settings, refreshAccount } = useFirebase();
  const { preference } = useTheme();

  const [section, setSection] = useState<DashboardSectionId>('overview');
  const [summary, setSummary] = useState<PrivacySummaryResponse | null>(null);
  const [inventoryQuery, setInventoryQuery] = useState('');

  // Editable privacy settings state
  const [discoverable, setDiscoverable] = useState(true);
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>('everyone');
  const [bioVisibility, setBioVisibility] = useState<ProfileVisibility>('everyone');
  const [locationVisibility, setLocationVisibility] = useState<ProfileVisibility>('everyone');
  const [interestsVisibility, setInterestsVisibility] = useState<ProfileVisibility>('everyone');
  const [communitiesVisibility, setCommunitiesVisibility] = useState<ProfileVisibility>('everyone');
  const [messagePermission, setMessagePermission] = useState<MessagePermission>('everyone');
  const [callPermission, setCallPermission] = useState<CallPermission>('everyone');
  const [firstMessageMode, setFirstMessageMode] = useState<FirstMessageMode>('requests');
  const [onlineVisibility, setOnlineVisibility] = useState<OnlineVisibility>('everyone');
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [activityVisibility, setActivityVisibility] = useState(true);
  const [recommendationEnabled, setRecommendationEnabled] = useState(true);
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [memorySharedEnabled, setMemorySharedEnabled] = useState(true);
  const [memoryAutoApprove, setMemoryAutoApprove] = useState(true);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Loaded domain slices
  const [blocks, setBlocks] = useState<BlockRecord[]>([]);
  const [devices, setDevices] = useState<UserDeviceRecord[]>([]);
  const [myMoments, setMyMoments] = useState<MomentFeedItem[]>([]);
  const [loadingMoments, setLoadingMoments] = useState(false);
  const [myCommunities, setMyCommunities] = useState<CommunityDiscoveryCard[]>([]);
  const [loadingCommunities, setLoadingCommunities] = useState(false);
  const [personalMemories, setPersonalMemories] = useState<MemoryRecord[]>([]);
  const [aiConversations, setAiConversations] = useState<AiConversationRecord[]>([]);
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setDiscoverable(settings.discoverable);
    setProfileVisibility(settings.profile_visibility);
    setBioVisibility(settings.bio_visibility ?? 'everyone');
    setLocationVisibility(settings.location_visibility ?? 'everyone');
    setInterestsVisibility(settings.interests_visibility ?? 'everyone');
    setCommunitiesVisibility(settings.communities_visibility ?? 'everyone');
    setMessagePermission(settings.message_permission);
    setCallPermission(settings.call_permission ?? 'everyone');
    setFirstMessageMode(settings.first_message_mode);
    setOnlineVisibility(settings.online_visibility);
    setReadReceiptsEnabled(settings.read_receipts_enabled);
    setActivityVisibility(settings.activity_visibility);
    setRecommendationEnabled(settings.recommendation_enabled);
    setMemoryEnabled(settings.memory_enabled !== false);
    setMemorySharedEnabled(settings.memory_shared_enabled !== false);
    setMemoryAutoApprove(settings.memory_auto_approve_high_confidence !== false);
  }, [settings]);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetchPrivacySummary();
      setSummary(res);
    } catch {
      // Non-blocking on initial paint
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!user) return;
    void listMyBlocks(user.uid).then(setBlocks).catch(() => undefined);
    void listRegisteredDevices(user.uid).then(setDevices).catch(() => undefined);
  }, [user]);

  useEffect(() => {
    if (!user || section !== 'ai') return;
    const unsubMem = subscribePersonalMemories(
      user.uid,
      setPersonalMemories,
      () => undefined
    );
    const unsubAi = subscribeAiConversations(user.uid, setAiConversations);
    return () => {
      unsubMem();
      unsubAi();
    };
  }, [user, section]);

  useEffect(() => {
    if (!user || section !== 'moments') return;
    setLoadingMoments(true);
    void fetchMomentsFeed()
      .then((res) => {
        const ownStack = res.stacks.find((s) => s.ownerUid === user.uid || s.isOwnStack);
        setMyMoments(ownStack?.moments ?? []);
      })
      .catch(() => setMyMoments([]))
      .finally(() => setLoadingMoments(false));
  }, [user, section]);

  useEffect(() => {
    if (!user || section !== 'communities') return;
    setLoadingCommunities(true);
    void fetchMyCommunities()
      .then((res) => setMyCommunities(res.items ?? []))
      .catch(() => setMyCommunities([]))
      .finally(() => setLoadingCommunities(false));
  }, [user, section]);

  const filteredInventory = useMemo(() => {
    const q = inventoryQuery.trim().toLowerCase();
    if (!q) return RIVEN_DATA_INVENTORY;
    return RIVEN_DATA_INVENTORY.filter(
      (entry) =>
        entry.category.toLowerCase().includes(q) ||
        entry.storageLocation.toLowerCase().includes(q) ||
        entry.deletionBehavior.toLowerCase().includes(q) ||
        entry.retentionException.toLowerCase().includes(q)
    );
  }, [inventoryQuery]);

  const handleSavePrivacy = async () => {
    if (!user) return;
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      await saveUserPrivacySettings(user.uid, {
        discoverable,
        profile_visibility: profileVisibility,
        bio_visibility: bioVisibility,
        location_visibility: locationVisibility,
        interests_visibility: interestsVisibility,
        communities_visibility: communitiesVisibility,
        message_permission: messagePermission,
        call_permission: callPermission,
        first_message_mode: firstMessageMode,
        online_visibility: onlineVisibility,
        read_receipts_enabled: readReceiptsEnabled,
        activity_visibility: activityVisibility,
        recommendation_enabled: recommendationEnabled,
        theme_preference: preference,
        presence_status: settings?.presence_status ?? 'online',
        memory_enabled: memoryEnabled,
        memory_shared_enabled: memorySharedEnabled,
        memory_auto_approve_high_confidence: memoryAutoApprove,
      });
      await refreshAccount();
      setFeedback('Privacy settings saved and enforced.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save privacy settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCommunityRecs = async (next: boolean) => {
    setError(null);
    setRecommendationEnabled(next);
    try {
      await setCommunityRecommendationPref(next);
      await handleSavePrivacy();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update recommendation preference.');
    }
  };

  const handleUnblock = async (blockedUid: string) => {
    if (!user) return;
    setError(null);
    try {
      await unblockUserAccount(user.uid, blockedUid);
      setBlocks((prev) => prev.filter((b) => b.blockedUid !== blockedUid));
      setFeedback('User unblocked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unblock user.');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!user) return;
    setError(null);
    try {
      await revokeRegisteredDevice(user.uid, deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      setFeedback('Device revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke device.');
    }
  };

  const handleDeleteMoment = async (momentId: string) => {
    setError(null);
    try {
      await deleteMoment(momentId);
      setMyMoments((prev) => prev.filter((m) => m.id !== momentId));
      setFeedback('Moment deleted immediately.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete Moment.');
    }
  };

  const handleSaveMemoryEdit = async (memory: MemoryRecord) => {
    if (!user || !editTitle.trim()) return;
    setError(null);
    try {
      await editMemoryRecord(memory, user.uid, { title: editTitle, content: editContent });
      setEditingMemoryId(null);
      setFeedback('Memory updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update memory.');
    }
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) return;
    setError(null);
    try {
      await requestPasswordReset(user.email);
      setResetSent(true);
      setFeedback('Password reset email sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl flex flex-col gap-5 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <Link
            to="/you"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] mb-1.5"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Back to You &amp; Settings</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <Shield className="size-6 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--riven-text-primary)]">
              Privacy &amp; Data Dashboard
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[var(--riven-text-muted)] mt-1">
            Inspect what RIVEN stores, manage visibility controls, export your personal data, or delete your account.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Download className="size-3.5" />}
            onClick={() => setSection('export')}
          >
            Export data
          </Button>
        </div>
      </div>

      {/* Global feedback */}
      {feedback && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)] flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
        {/* Mobile horizontal tabs / Desktop vertical nav */}
        <nav
          aria-label="Privacy sections"
          className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0 lg:sticky lg:top-5 p-1.5 rounded-[var(--riven-radius-lg)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)]"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon, danger }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setError(null);
                  setSection(id);
                }}
                className={cn(
                  'min-h-[40px] px-3 py-2 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer text-left shrink-0',
                  active
                    ? danger
                      ? 'bg-[var(--riven-danger-soft)] text-[var(--riven-danger)] font-semibold'
                      : 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] font-semibold'
                    : danger
                      ? 'text-[var(--riven-danger)]/85 hover:bg-[var(--riven-danger-soft)]/60'
                      : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)]'
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content Panel */}
        <div className="min-w-0 flex flex-col gap-5">
          {section === 'overview' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Surface padding="sm" className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--riven-text-muted)]">Profile visibility</span>
                  <span className="text-sm font-semibold text-[var(--riven-text-primary)] capitalize">
                    {profileVisibility === 'nobody' ? 'Private' : profileVisibility}
                  </span>
                </Surface>
                <Surface padding="sm" className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--riven-text-muted)]">Discoverable</span>
                  <span className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    {discoverable ? 'Visible in search' : 'Hidden from search'}
                  </span>
                </Surface>
                <Surface padding="sm" className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--riven-text-muted)]">Conversation Memory</span>
                  <span className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    {memoryEnabled ? 'Enabled' : 'Paused'}
                  </span>
                </Surface>
                <Surface padding="sm" className="flex flex-col gap-1">
                  <span className="text-[11px] text-[var(--riven-text-muted)]">Exports / Blockers</span>
                  <span className="text-sm font-semibold text-[var(--riven-text-primary)] tabular-nums">
                    {summary ? `${summary.exportCount} exports · ${summary.ownedCommunities.length} owned` : '—'}
                  </span>
                </Surface>
              </div>

              <Surface padding="md" className="flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--riven-border)]">
                  <div className="flex items-start gap-2.5">
                    <Database className="size-4.5 text-[var(--riven-accent)] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                        Personal Data Inventory ({RIVEN_DATA_INVENTORY.length} categories)
                      </h2>
                      <p className="text-xs text-[var(--riven-text-muted)]">
                        Exact storage locations, export eligibility, deletion behavior, and retention exceptions across RIVEN.
                      </p>
                    </div>
                  </div>
                  <div className="sm:w-64">
                    <Input
                      value={inventoryQuery}
                      onChange={(e) => setInventoryQuery(e.target.value)}
                      placeholder="Filter inventory..."
                      leftAdornment={<Search className="size-4" />}
                    />
                  </div>
                </div>

                <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--riven-border)] text-[var(--riven-text-muted)]">
                        <th className="py-2 pr-3 font-medium">Category</th>
                        <th className="py-2 pr-3 font-medium">Storage location</th>
                        <th className="py-2 pr-3 font-medium">Export</th>
                        <th className="py-2 pr-3 font-medium">Deletion behavior</th>
                        <th className="py-2 font-medium">Retention exception</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--riven-border)]">
                      {filteredInventory.map((entry) => (
                        <tr key={entry.id} className="align-top">
                          <td className="py-2.5 pr-3 font-semibold text-[var(--riven-text-primary)] whitespace-nowrap">
                            {entry.number}. {entry.category}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--riven-text-secondary)]">
                            {entry.storageLocation}
                          </td>
                          <td className="py-2.5 pr-3 text-[var(--riven-accent)] font-medium whitespace-nowrap">
                            {entry.exportEligible ? 'Eligible' : 'No'}
                          </td>
                          <td className="py-2.5 pr-3 text-[var(--riven-text-secondary)]">
                            {entry.deletionBehavior}
                          </td>
                          <td className="py-2.5 text-[var(--riven-text-muted)]">
                            {entry.retentionException}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Surface>
            </>
          )}

          {section === 'profile' && (
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-3 border-b border-[var(--riven-border)]">
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Profile Privacy &amp; Discoverability
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  These settings are protected and enforced across your account.
                </p>
              </div>

              <div className="divide-y divide-[var(--riven-border)]">
                <Toggle
                  checked={discoverable}
                  onChange={setDiscoverable}
                  label="Discoverable by @username and RVN- ID"
                  description="Appear in people search and discovery suggestions."
                />
                <Toggle
                  checked={activityVisibility}
                  onChange={setActivityVisibility}
                  label="Activity visibility"
                  description="Show basic participation updates in public spaces."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[var(--riven-border)]">
                {(
                  [
                    ['Profile visibility', profileVisibility, setProfileVisibility],
                    ['Bio visibility', bioVisibility, setBioVisibility],
                    ['Location visibility', locationVisibility, setLocationVisibility],
                    ['Interests visibility', interestsVisibility, setInterestsVisibility],
                    ['Communities visibility', communitiesVisibility, setCommunitiesVisibility],
                  ] as const
                ).map(([label, val, setter]) => (
                  <label key={label} className="flex flex-col gap-1.5 text-xs">
                    <span className="font-medium text-[var(--riven-text-primary)]">{label}</span>
                    <select
                      value={val}
                      onChange={(e) => setter(e.target.value as ProfileVisibility)}
                      className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                    >
                      <option value="everyone">Everyone</option>
                      <option value="communities">Shared communities</option>
                      <option value="nobody">Only me (Private)</option>
                    </select>
                  </label>
                ))}
              </div>

              <div className="flex justify-end">
                <Button type="button" loading={saving} onClick={() => void handleSavePrivacy()}>
                  Save profile privacy
                </Button>
              </div>

              <ExplanationCards ids={['discoverable', 'profile_visibility']} />
            </Surface>
          )}

          {section === 'messaging' && (
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-3 border-b border-[var(--riven-border)]">
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Messaging &amp; Contact Privacy
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Separate controls for first contact, calls, read receipts, online presence, and blocking.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[var(--riven-text-primary)]">
                    Who can send first messages
                  </span>
                  <select
                    value={messagePermission}
                    onChange={(e) => setMessagePermission(e.target.value as MessagePermission)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[var(--riven-text-primary)]">
                    First-message delivery
                  </span>
                  <select
                    value={firstMessageMode}
                    onChange={(e) => setFirstMessageMode(e.target.value as FirstMessageMode)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="requests">Message Requests</option>
                    <option value="direct">Main Inbox directly</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[var(--riven-text-primary)]">
                    Who can call you
                  </span>
                  <select
                    value={callPermission}
                    onChange={(e) => setCallPermission(e.target.value as CallPermission)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="conversations">Existing conversations only</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[var(--riven-text-primary)]">
                    Online status visibility
                  </span>
                  <select
                    value={onlineVisibility}
                    onChange={(e) => setOnlineVisibility(e.target.value as OnlineVisibility)}
                    className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="communities">Shared communities</option>
                    <option value="nobody">Hidden</option>
                  </select>
                </label>
              </div>

              <div className="divide-y divide-[var(--riven-border)] border-t border-[var(--riven-border)]">
                <Toggle
                  checked={readReceiptsEnabled}
                  onChange={setReadReceiptsEnabled}
                  label="Read receipts"
                  description="Share when you have read incoming messages."
                />
              </div>

              <div className="flex justify-end">
                <Button type="button" loading={saving} onClick={() => void handleSavePrivacy()}>
                  Save messaging privacy
                </Button>
              </div>

              <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Ban className="size-4 text-[var(--riven-danger)]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Blocked accounts ({blocks.length})
                  </h3>
                </div>
                {blocks.length === 0 ? (
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    No blocked accounts.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
                    {blocks.map((b) => (
                      <li key={b.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-mono text-[var(--riven-text-primary)] truncate">
                            {b.blockedUid}
                          </p>
                          {b.reason && (
                            <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                              {b.reason}
                            </p>
                          )}
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleUnblock(b.blockedUid)}
                        >
                          Unblock
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <ExplanationCards
                ids={['message_permission', 'first_message_mode', 'read_receipts', 'online_visibility', 'blocking']}
              />
            </Surface>
          )}

          {section === 'moments' && (
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-3 border-b border-[var(--riven-border)]">
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Moments Privacy &amp; Active Items
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Moments automatically expire after 24 hours. RIVEN does not keep a permanent Moment archive.
                </p>
              </div>

              <ExplanationCards ids={['moments_ttl']} />

              <div className="flex flex-col gap-2.5">
                <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                  Your active Moments ({myMoments.length})
                </h3>
                {loadingMoments ? (
                  <div className="py-5 flex items-center gap-2 text-xs text-[var(--riven-text-muted)]">
                    <Loader2 className="size-4 animate-spin" />
                    <span>Loading active Moments...</span>
                  </div>
                ) : myMoments.length === 0 ? (
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    You have no active Moments right now.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
                    {myMoments.map((m) => (
                      <li key={m.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                            {m.contentType === 'text'
                              ? m.textContent
                              : m.caption || `${m.contentType} Moment`}
                          </p>
                          <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5">
                            Audience: {m.audienceType} · {m.viewerCount ?? 0} viewers ·{' '}
                            {formatMomentTimeRemaining(m.expiresAtMs)}
                          </p>
                        </div>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void handleDeleteMoment(m.id)}
                        >
                          Delete
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Surface>
          )}

          {section === 'communities' && (
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-3 border-b border-[var(--riven-border)]">
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Community Privacy &amp; Memberships
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Manage recommendations and review communities you belong to or own.
                </p>
              </div>

              <div className="divide-y divide-[var(--riven-border)]">
                <Toggle
                  checked={recommendationEnabled}
                  onChange={(next) => void handleToggleCommunityRecs(next)}
                  label="Personalized community & people recommendations"
                  description="Uses your selected topics and interests to suggest relevant spaces."
                />
              </div>

              <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--riven-border)]">
                <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                  Your communities ({myCommunities.length})
                </h3>
                {loadingCommunities ? (
                  <div className="py-5 flex items-center gap-2 text-xs text-[var(--riven-text-muted)]">
                    <Loader2 className="size-4 animate-spin" />
                    <span>Loading memberships...</span>
                  </div>
                ) : myCommunities.length === 0 ? (
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    You have not joined any communities yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
                    {myCommunities.map((c) => (
                      <li key={c.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                            {c.name}
                          </p>
                          <p className="text-[11px] text-[var(--riven-text-muted)]">
                            {c.visibility} · Role: {c.myRole || 'member'} · {c.memberCount} members
                          </p>
                        </div>
                        <Link
                          to={`/communities/${encodeURIComponent(c.id)}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-accent)] hover:underline shrink-0"
                        >
                          <span>Open</span>
                          <ExternalLink className="size-3.5" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11px] text-[var(--riven-text-muted)]">
                  Communities you own must have ownership transferred or be archived before deleting your account.
                </p>
              </div>
            </Surface>
          )}

          {section === 'ai' && (
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-3 border-b border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                    AI &amp; Conversation Memory Privacy
                  </h2>
                  <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                    Control what information RIVEN processes and inspect or remove saved memories and AI chats.
                  </p>
                </div>
                <Link
                  to="/memory"
                  className="text-xs font-medium text-[var(--riven-accent)] hover:underline"
                >
                  Open full Memory hub
                </Link>
              </div>

              <div className="divide-y divide-[var(--riven-border)]">
                <Toggle
                  checked={memoryEnabled}
                  onChange={setMemoryEnabled}
                  label="Enable Conversation Memory"
                  description="Extract personal tasks, commitments, and decisions from authorized chats."
                />
                <Toggle
                  checked={memorySharedEnabled}
                  onChange={setMemorySharedEnabled}
                  label="Allow shared group memories"
                  description="Allow collaborative memories inside active group chats."
                />
                <Toggle
                  checked={memoryAutoApprove}
                  onChange={setMemoryAutoApprove}
                  label="Auto-approve high-confidence facts"
                  description="Uncertain suggestions remain queued for manual review."
                />
              </div>

              <div className="flex justify-end">
                <Button type="button" loading={saving} onClick={() => void handleSavePrivacy()}>
                  Save AI preferences
                </Button>
              </div>

              <ExplanationCards ids={['ai_memory']} />

              <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                  Personal memories ({personalMemories.length})
                </h3>
                {personalMemories.length === 0 ? (
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    No personal memories stored yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)] max-h-80 overflow-y-auto">
                    {personalMemories.map((mem) => (
                      <li key={mem.id} className="p-3 flex flex-col gap-2">
                        {editingMemoryId === mem.id ? (
                          <div className="flex flex-col gap-2">
                            <Input
                              label="Title"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                            />
                            <textarea
                              rows={2}
                              value={editContent}
                              onChange={(e) => setEditContent(e.target.value)}
                              className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setEditingMemoryId(null)}
                              >
                                Cancel
                              </Button>
                              <Button size="sm" onClick={() => void handleSaveMemoryEdit(mem)}>
                                Save
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                                {mem.title}
                              </p>
                              <p className="text-[11px] text-[var(--riven-text-secondary)] mt-0.5 line-clamp-2">
                                {mem.content}
                              </p>
                              <p className="text-[10px] font-mono text-[var(--riven-text-muted)] mt-1">
                                {mem.category} · {mem.status}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {mem.status === 'suggested' && user && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void reviewMemoryRecord(mem, user.uid, 'approved')}
                                >
                                  Approve
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditingMemoryId(mem.id);
                                  setEditTitle(mem.title);
                                  setEditContent(mem.content);
                                }}
                              >
                                Edit
                              </Button>
                              {user && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                                  onClick={() => void deleteMemoryRecord(mem, user.uid)}
                                >
                                  Delete
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pt-4 border-t border-[var(--riven-border)] flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                  AI Assistant conversations ({aiConversations.length})
                </h3>
                {aiConversations.length === 0 ? (
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    No AI assistant conversations saved.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
                    {aiConversations.map((conv) => (
                      <li key={conv.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                            {conv.title || 'Assistant conversation'}
                          </p>
                          <p className="text-[11px] text-[var(--riven-text-muted)]">
                            {conv.messageCount || 0} messages
                          </p>
                        </div>
                        {user && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                            onClick={() => void deleteAiConversation(conv.id, user.uid)}
                          >
                            Delete
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Surface>
          )}

          {section === 'security' && (
            <Surface padding="md" className="flex flex-col gap-5">
              <div className="pb-3 border-b border-[var(--riven-border)]">
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Account Security &amp; Registered Devices
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Review your authentication status, active browser registrations, and session controls.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
                    <ShieldCheck className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                    <span>Email verification</span>
                  </div>
                  <p className="text-xs text-[var(--riven-text-secondary)] mt-1 font-mono truncate">
                    {user?.email || 'No email'} · {user?.emailVerified ? 'Verified' : 'Unverified'}
                  </p>
                </div>

                <div className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
                    <KeyRound className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                    <span>Permanent ID</span>
                  </div>
                  <p className="text-xs text-[var(--riven-text-secondary)] mt-1 font-mono">
                    {profile?.publicId || 'Pending'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-2 border-t border-[var(--riven-border)]">
                <div className="flex items-center gap-2">
                  <Smartphone className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                    Registered devices ({devices.length})
                  </h3>
                </div>
                {devices.length === 0 ? (
                  <p className="text-xs text-[var(--riven-text-muted)]">
                    No notification devices registered yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
                    {devices.map((dev) => (
                      <li key={dev.id} className="p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                            {dev.label}
                          </p>
                          <p className="text-[11px] text-[var(--riven-text-muted)]">
                            {dev.platform} · {dev.browser} · Permission: {dev.permission}
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleRevokeDevice(dev.id)}
                        >
                          Revoke
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--riven-border)]">
                {user?.email && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={resetSent}
                    onClick={() => void handleSendPasswordReset()}
                  >
                    {resetSent ? 'Reset link sent' : 'Send password reset email'}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<LogOut className="size-3.5" />}
                  onClick={() => void logoutUser()}
                >
                  Sign out
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void signOutAllAccounts()}
                >
                  Sign out all saved accounts
                </Button>
              </div>
            </Surface>
          )}

          {section === 'export' && (
            <DataExportSection
              recentAuthValid={Boolean(summary?.recentAuthValid)}
              onAuthRefreshed={() => void loadSummary()}
            />
          )}

          {section === 'deletion' && (
            <AccountDeletionSection
              recentAuthValid={Boolean(summary?.recentAuthValid)}
              onAuthRefreshed={() => void loadSummary()}
            />
          )}
        </div>
      </div>
    </div>
  );
}
