import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Layers,
  MessageSquare,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LoadingState } from '../../components/feedback/LoadingState';
import { PageHeader } from '../../components/shared/PageHeader';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { fetchServerHealth, type ApiHealthResponse } from '../../services/healthService';
import {
  MomentComposerModal,
  MomentsTray,
  MomentViewerModal,
  useMomentsFeed,
} from '../moments';

const WORKSPACES = [
  {
    title: 'Connect',
    description:
      'Private and group conversations with configurable routing between your Main Inbox and Message Requests.',
    to: '/chats',
    cta: 'Open Chats',
    icon: MessageSquare,
  },
  {
    title: 'Moments',
    description:
      'Temporary photo, video, and text updates shared with chosen audiences that expire after 24 hours.',
    to: '/moments',
    cta: 'Open Moments',
    icon: Clock,
  },
  {
    title: 'Live Rooms',
    description:
      'Host or join interactive public, community, and private audio spaces with speaking requests and moderation.',
    to: '/rooms',
    cta: 'Open Live Rooms',
    icon: Radio,
  },
  {
    title: 'Discover & Communities',
    description:
      'Search people by @username or permanent RVN- ID, explore topic communities, and manage invite links.',
    to: '/discover',
    cta: 'Explore Discover',
    icon: Compass,
  },
  {
    title: 'Conversation Memory',
    description:
      'Permission-aware summaries, decisions, commitments, and searchable context from your discussions.',
    to: '/memory',
    cta: 'View Memory',
    icon: Brain,
  },
  {
    title: 'Identity & Privacy',
    description:
      'Update your profile, interests, discoverability controls, blocked accounts, and appearance.',
    to: '/you',
    cta: 'Manage You',
    icon: Layers,
  },
] as const;

export function HomeFoundationPage() {
  useDocumentTitle('Home');
  const { connection, configSummary, authReady, profile, settings, recheckConnection } =
    useFirebase();

  const [copiedId, setCopiedId] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [apiHealth, setApiHealth] = useState<ApiHealthResponse | null>(null);
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [momentComposerOpen, setMomentComposerOpen] = useState(false);
  const [momentViewerOwnerUid, setMomentViewerOwnerUid] = useState<string | null>(null);

  const momentsFeed = useMomentsFeed(Boolean(profile && profile.accountStatus === 'active'));

  const loadHealth = useCallback(async () => {
    setApiLoading(true);
    setApiError(null);
    try {
      const payload = await fetchServerHealth();
      setApiHealth(payload);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to reach /api/health');
    } finally {
      setApiLoading(false);
    }
  }, []);

  useEffect(() => {
    if (statusOpen && !apiHealth && !apiLoading) {
      void loadHealth();
    }
  }, [statusOpen, apiHealth, apiLoading, loadHealth]);

  const handleCopyId = async () => {
    if (!profile?.publicId) return;
    try {
      await navigator.clipboard.writeText(profile.publicId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const capabilities = [
    {
      label: 'Cloud Firestore',
      detail:
        connection.state === 'connected'
          ? `Connected to ${configSummary.firestoreDatabaseId}`
          : connection.detail,
      status:
        connection.state === 'connected'
          ? 'ready'
          : connection.state === 'checking'
            ? 'manual'
            : 'error',
    },
    {
      label: 'Firebase Authentication',
      detail: authReady ? `Active (${configSummary.authDomain})` : 'Initializing...',
      status: authReady ? 'ready' : 'manual',
    },
    {
      label: 'Trusted API Server',
      detail: apiHealth ? 'Online' : apiError || 'Checking...',
      status: apiHealth ? 'ready' : apiError ? 'error' : 'manual',
    },
  ] as const;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={profile ? `Welcome back, ${profile.displayName}` : 'RIVEN'}
        subtitle="More than messages. Conversations that remember."
        action={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="md" onClick={() => setStatusOpen(true)}>
              Service status
            </Button>
            <Link to="/discover">
              <Button variant="primary" size="md" rightIcon={<ArrowRight className="size-4" />}>
                Explore Discover
              </Button>
            </Link>
          </div>
        }
      />

      <MomentsTray
        profile={profile}
        stacks={momentsFeed.stacks}
        loading={momentsFeed.loading}
        error={momentsFeed.error}
        onRefresh={() => void momentsFeed.refresh()}
        onCreateMoment={() => setMomentComposerOpen(true)}
        onOpenStack={(ownerUid) => setMomentViewerOwnerUid(ownerUid)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Editorial Workspace List */}
        <Surface padding="none" className="lg:col-span-8 overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--riven-border)]">
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              Your RIVEN spaces
            </h2>
          </div>

          <ul className="divide-y divide-[var(--riven-border)]">
            {WORKSPACES.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title}>
                  <Link
                    to={item.to}
                    className="px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--riven-bg-subtle)] transition-colors group"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
                        <Icon className="size-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--riven-accent)] whitespace-nowrap shrink-0 group-hover:underline">
                      <span>{item.cta}</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Surface>

        {/* Right Identity & Privacy Summary Rail */}
        <Surface className="lg:col-span-4 flex flex-col gap-5">
          {profile && (
            <>
              <div className="flex items-center gap-3.5">
                <Avatar
                  name={profile.displayName || profile.username}
                  src={profile.avatarUrl || undefined}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="text-base font-semibold text-[var(--riven-text-primary)] truncate">
                    {profile.displayName}
                  </p>
                  <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate">
                    @{profile.username}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[var(--riven-border)] border-y border-[var(--riven-border)] text-xs">
                <div className="py-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[var(--riven-text-muted)]">Permanent ID</p>
                    <p className="mt-0.5 font-mono font-semibold text-[var(--riven-text-primary)]">
                      {profile.publicId}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleCopyId}
                    leftIcon={copiedId ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  >
                    {copiedId ? 'Copied' : 'Copy'}
                  </Button>
                </div>

                <div className="py-3 flex items-center justify-between gap-2">
                  <span className="text-[var(--riven-text-muted)]">Discovery search</span>
                  <span className="font-medium text-[var(--riven-text-primary)]">
                    {settings?.discoverable ?? profile.discoverable ? 'Visible' : 'Hidden'}
                  </span>
                </div>

                <div className="py-3 flex items-center justify-between gap-2">
                  <span className="text-[var(--riven-text-muted)]">First messages</span>
                  <span className="font-medium text-[var(--riven-text-primary)]">
                    {(settings?.first_message_mode ?? profile.firstMessageMode) === 'direct'
                      ? 'Main Inbox'
                      : 'Message Requests'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <Link to="/profile" className="w-full">
                  <Button variant="primary" size="md" className="w-full">
                    View personal profile
                  </Button>
                </Link>
                <Link to="/you" className="w-full">
                  <Button variant="secondary" size="md" className="w-full">
                    Account &amp; privacy settings
                  </Button>
                </Link>
              </div>
            </>
          )}
        </Surface>
      </div>

      <Dialog
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        title="Connected Services"
        description={`Project ${configSummary.projectId || 'unconfigured'}`}
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void Promise.all([recheckConnection(), loadHealth()])}
              leftIcon={<RefreshCw className="size-3.5" />}
            >
              Recheck
            </Button>
            <Button variant="primary" size="sm" onClick={() => setStatusOpen(false)}>
              Done
            </Button>
          </div>
        }
      >
        {apiLoading && !apiHealth ? (
          <LoadingState label="Checking service health..." />
        ) : (
          <ul className="divide-y divide-[var(--riven-border)]">
            {capabilities.map((item) => (
              <li key={item.label} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--riven-text-primary)]">
                    {item.label}
                  </p>
                  <p className="text-xs text-[var(--riven-text-muted)] truncate">{item.detail}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium shrink-0">
                  {item.status === 'ready' && (
                    <>
                      <CheckCircle2 className="size-4 text-[var(--riven-success)]" />
                      <span className="text-[var(--riven-success)]">Online</span>
                    </>
                  )}
                  {item.status === 'manual' && (
                    <>
                      <Clock className="size-4 text-[var(--riven-warning)]" />
                      <span className="text-[var(--riven-warning)]">Pending</span>
                    </>
                  )}
                  {item.status === 'error' && (
                    <>
                      <AlertCircle className="size-4 text-[var(--riven-danger)]" />
                      <span className="text-[var(--riven-danger)]">Error</span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      <MomentComposerModal
        open={momentComposerOpen}
        callerProfile={profile}
        onClose={() => setMomentComposerOpen(false)}
        onPublished={() => void momentsFeed.refresh()}
      />

      <MomentViewerModal
        open={momentViewerOwnerUid !== null}
        stacks={momentsFeed.stacks}
        initialOwnerUid={momentViewerOwnerUid}
        callerProfile={profile}
        readReceiptsEnabled={settings?.read_receipts_enabled !== false}
        onClose={() => setMomentViewerOwnerUid(null)}
        onMomentViewed={momentsFeed.handleMomentViewed}
        onReactionUpdated={momentsFeed.handleReactionUpdated}
        onMomentRemoved={momentsFeed.handleMomentRemoved}
        onBlockedOwner={momentsFeed.handleBlockedOwner}
      />
    </div>
  );
}
