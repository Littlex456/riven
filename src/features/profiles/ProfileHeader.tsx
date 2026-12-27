import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  Calendar,
  Check,
  Copy,
  Edit3,
  Flag,
  Link2,
  Lock,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  Phone,
  QrCode,
  Settings,
  Video,
} from 'lucide-react';
import { QrCodeModal } from '../../components/shared/QrCodeModal';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { cn } from '../../lib/utilities/cn';
import { getPresenceLabel, PresenceDot } from '../messaging/PresenceBadge';
import type {
  EffectivePresenceStatus,
  MomentAuthorStack,
  ResolvedProfileView,
} from '../../types/domain';

export interface ProfileHeaderProps {
  profile: ResolvedProfileView;
  presenceStatus?: EffectivePresenceStatus;
  activeMomentStack?: MomentAuthorStack | null;
  onOpenMoment?: () => void;
  onEdit?: () => void;
  onMessageAction?: () => void;
  onCallAction?: (callType: 'voice' | 'video') => void;
  onReport?: () => void;
  onBlock?: () => void;
  previewNotice?: string;
}

function formatJoinedDate(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
}

export function ProfileHeader({
  profile,
  presenceStatus = 'offline',
  activeMomentStack,
  onOpenMoment,
  onEdit,
  onMessageAction,
  onCallAction,
  onReport,
  onBlock,
  previewNotice,
}: ProfileHeaderProps) {
  const [coverFailed, setCoverFailed] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    setCoverFailed(false);
  }, [profile.coverImageUrl]);

  const showCover = Boolean(profile.coverImageUrl && !coverFailed);
  const joinedLabel = formatJoinedDate(profile.joinedAt);

  const handleCopyId = async () => {
    if (!profile.publicId) return;
    try {
      await navigator.clipboard.writeText(profile.publicId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyLink = async () => {
    if (typeof window === 'undefined') return;
    const sharePath = profile.username ? `/u/@${profile.username}` : `/u/${profile.publicId}`;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${sharePath}`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <Surface padding="none" className="overflow-hidden rounded-[var(--riven-radius-xl)] shadow-[var(--riven-shadow-md)]">
      {/* Cover Banner */}
      <div className="relative h-36 sm:h-48 w-full bg-[var(--riven-bg-subtle)] overflow-hidden">
        {showCover ? (
          <>
            <img
              src={profile.coverImageUrl}
              alt={`${profile.displayName} profile banner`}
              referrerPolicy="no-referrer"
              onError={() => setCoverFailed(true)}
              className="size-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent"
            />
          </>
        ) : (
          <div
            aria-hidden="true"
            className="size-full"
            style={{
              background:
                'radial-gradient(circle at 20% 25%, color-mix(in srgb, var(--riven-accent) 26%, transparent), transparent 55%), linear-gradient(135deg, var(--riven-accent-soft) 0%, var(--riven-bg-subtle) 60%, var(--riven-bg-surface) 100%)',
            }}
          />
        )}

        {previewNotice && (
          <div className="absolute top-3 left-4 right-4 flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-black/65 text-white text-xs backdrop-blur-md">
            <span>{previewNotice}</span>
          </div>
        )}
      </div>

      {/* Identity & Actions */}
      <div className="px-5 sm:px-7 pb-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-14 relative z-10">
          <div className="relative w-fit">
            {activeMomentStack && activeMomentStack.moments.length > 0 && onOpenMoment ? (
              <button
                type="button"
                onClick={onOpenMoment}
                aria-label={
                  profile.isOwnProfile
                    ? 'View your active Moment'
                    : `View ${profile.displayName || profile.username}'s active Moment`
                }
                className={cn(
                  'rounded-full p-[3.5px] transition-transform hover:scale-[1.03] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] cursor-pointer shadow-[var(--riven-shadow-md)]',
                  activeMomentStack.hasUnseen || profile.isOwnProfile
                    ? 'bg-gradient-to-tr from-[var(--riven-accent)] via-teal-400 to-emerald-300'
                    : 'bg-[var(--riven-border-strong)]'
                )}
              >
                <div className="rounded-full bg-[var(--riven-bg-surface)] p-[3px]">
                  <Avatar
                    name={profile.displayName || profile.username}
                    src={profile.avatarUrl || undefined}
                    size="lg"
                    className="size-24 sm:size-28 text-2xl border-0"
                  />
                </div>
              </button>
            ) : (
              <Avatar
                name={profile.displayName || profile.username}
                src={profile.avatarUrl || undefined}
                size="lg"
                className="size-24 sm:size-28 text-2xl ring-4 ring-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)]"
              />
            )}
            {profile.canViewPresence && !profile.isOwnProfile && (
              <PresenceDot
                status={presenceStatus}
                className="absolute bottom-1.5 right-1.5 size-4 ring-2 ring-[var(--riven-bg-surface)] pointer-events-none"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:pb-1">
            {profile.isOwnProfile ? (
              <>
                {onEdit && (
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={onEdit}
                    leftIcon={<Edit3 className="size-4" />}
                  >
                    Edit profile
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => void handleCopyLink()}
                  leftIcon={copiedLink ? <Check className="size-4" /> : <Link2 className="size-4" />}
                >
                  {copiedLink ? 'Link copied' : 'Copy link'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setQrOpen(true)}
                  leftIcon={<QrCode className="size-4" />}
                  aria-label="Show profile QR code"
                >
                  QR code
                </Button>
                <Link to="/you">
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    leftIcon={<Settings className="size-4" />}
                  >
                    Settings
                  </Button>
                </Link>
              </>
            ) : (
              <>
                {profile.canMessage && onMessageAction ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={onMessageAction}
                    leftIcon={
                      profile.existingConversationId || profile.messageRoute === 'direct' ? (
                        <MessageSquare className="size-4" />
                      ) : (
                        <MessageSquarePlus className="size-4" />
                      )
                    }
                  >
                    {profile.existingConversationId
                      ? 'Open chat'
                      : profile.messageRoute === 'direct'
                        ? 'Message'
                        : 'Send request'}
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--riven-text-muted)] px-2 py-2">
                    <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{profile.messageReason || 'Messages disabled'}</span>
                  </span>
                )}

                {profile.canCall && onCallAction ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => onCallAction('voice')}
                      aria-label={`Voice call ${profile.displayName}`}
                      leftIcon={<Phone className="size-4" />}
                    >
                      Call
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => onCallAction('video')}
                      aria-label={`Video call ${profile.displayName}`}
                      leftIcon={<Video className="size-4" />}
                    >
                      Video
                    </Button>
                  </>
                ) : profile.callReason ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--riven-text-muted)] px-2 py-2">
                    <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{profile.callReason}</span>
                  </span>
                ) : null}

                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => void handleCopyLink()}
                  leftIcon={copiedLink ? <Check className="size-4" /> : <Link2 className="size-4" />}
                >
                  {copiedLink ? 'Copied' : 'Share'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setQrOpen(true)}
                  leftIcon={<QrCode className="size-4" />}
                  aria-label={`Show QR code for ${profile.displayName || profile.username}`}
                >
                  QR
                </Button>

                {onReport && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={onReport}
                    aria-label={`Report ${profile.displayName}`}
                    leftIcon={<Flag className="size-4" />}
                  >
                    Report
                  </Button>
                )}

                {onBlock && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={onBlock}
                    aria-label={`Block ${profile.displayName}`}
                    className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                    leftIcon={<Ban className="size-4" />}
                  >
                    Block
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--riven-text-primary)] [text-wrap:balance]">
              {profile.displayName || profile.username}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--riven-text-muted)]">
              <span className="font-mono font-medium text-[var(--riven-text-secondary)]">
                @{profile.username}
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => void handleCopyId()}
                title="Copy permanent RIVEN ID"
                className="inline-flex items-center gap-1 font-mono tabular-nums hover:text-[var(--riven-accent)] transition-colors cursor-pointer"
              >
                <span>{profile.publicId}</span>
                {copiedId ? (
                  <Check className="size-3 text-[var(--riven-success)]" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
              </button>

              {profile.canViewPresence && !profile.isOwnProfile && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{getPresenceLabel(presenceStatus)}</span>
                </>
              )}

              {profile.canViewLocation && profile.location && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3 shrink-0" aria-hidden="true" />
                    <span>{profile.location}</span>
                  </span>
                </>
              )}

              {joinedLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="size-3 shrink-0" aria-hidden="true" />
                    <span>Joined {joinedLabel}</span>
                  </span>
                </>
              )}
            </div>
          </div>

          {profile.canViewBio && profile.bio && (
            <p className="mt-1 text-sm sm:text-[15px] text-[var(--riven-text-secondary)] leading-relaxed max-w-2xl whitespace-pre-line">
              {profile.bio}
            </p>
          )}
        </div>
      </div>

      <QrCodeModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title={profile.displayName || `@${profile.username}`}
        subtitle="Scan to open this RIVEN profile in person."
        badgeText={`@${profile.username}${profile.publicId ? ` · ${profile.publicId}` : ''}`}
        value={
          typeof window !== 'undefined'
            ? `${window.location.origin}${profile.username ? `/u/@${profile.username}` : `/u/${profile.publicId}`}`
            : ''
        }
        fileName={`riven-${profile.username || profile.publicId}-qr.png`}
      />
    </Surface>
  );
}
