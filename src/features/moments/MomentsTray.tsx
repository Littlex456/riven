import { Link } from 'react-router-dom';
import { Clock, Plus, RefreshCw } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Surface } from '../../components/ui/Surface';
import { cn } from '../../lib/utilities/cn';
import type { MomentAuthorStack, PublicUser } from '../../types/domain';
import { formatMomentTimeRemaining } from '../../services/momentService';

interface MomentsTrayProps {
  profile: PublicUser | null;
  stacks: MomentAuthorStack[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onCreateMoment: () => void;
  onOpenStack: (ownerUid: string) => void;
  compact?: boolean;
}

export function MomentsTray({
  profile,
  stacks,
  loading,
  error,
  onRefresh,
  onCreateMoment,
  onOpenStack,
  compact = false,
}: MomentsTrayProps) {
  const ownStack = stacks.find((s) => s.isOwnStack) ?? null;
  const peerStacks = stacks.filter((s) => !s.isOwnStack);

  return (
    <Surface padding={compact ? 'sm' : 'md'} className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
            Moments
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--riven-text-muted)] whitespace-nowrap">
            <Clock className="size-3" aria-hidden="true" />
            24h updates
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh Moments"
            className="min-h-[36px] min-w-[36px] rounded-[var(--riven-radius-md)] inline-flex items-center justify-center text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </button>
          <Link
            to="/moments"
            className="min-h-[36px] px-2.5 inline-flex items-center text-xs font-medium text-[var(--riven-accent)] hover:underline whitespace-nowrap"
          >
            All Moments
          </Link>
        </div>
      </div>

      {error && (
        <p className="mb-2 text-xs text-[var(--riven-danger)]">{error}</p>
      )}

      <div className="flex items-start gap-3.5 overflow-x-auto pb-1 pr-6 no-scrollbar scroll-fade-r">
        {/* Own Moment / Create Tile */}
        <div className="flex flex-col items-center gap-1.5 shrink-0 w-[72px]">
          <div className="relative">
            <button
              type="button"
              onClick={() => (ownStack ? onOpenStack(ownStack.ownerUid) : onCreateMoment())}
              aria-label={ownStack ? 'View your active Moment' : 'Create a new Moment'}
              className={cn(
                'size-14 rounded-full p-[2.5px] transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] cursor-pointer',
                ownStack
                  ? 'bg-gradient-to-tr from-[var(--riven-accent)] via-teal-400 to-emerald-300'
                  : 'border-2 border-dashed border-[var(--riven-border-strong)] hover:border-[var(--riven-accent)]'
              )}
            >
              <div className="size-full rounded-full overflow-hidden bg-[var(--riven-bg-surface)] p-[1.5px]">
                <Avatar
                  name={profile?.displayName || profile?.username || 'You'}
                  src={profile?.avatarUrl || undefined}
                  size="md"
                  className="size-full border-0"
                />
              </div>
            </button>
            <button
              type="button"
              onClick={onCreateMoment}
              aria-label="Add new Moment"
              className="absolute -bottom-0.5 -right-0.5 size-6 rounded-full bg-[var(--riven-accent)] text-white border-2 border-[var(--riven-bg-surface)] inline-flex items-center justify-center hover:bg-[var(--riven-accent-hover)] transition-colors shadow-xs"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </div>
          <span className="text-[11px] font-medium text-[var(--riven-text-primary)] truncate w-full text-center">
            {ownStack ? 'Your Moment' : 'New Moment'}
          </span>
          {ownStack && ownStack.moments[0] && (
            <span className="text-[10px] text-[var(--riven-text-muted)] truncate w-full text-center">
              {formatMomentTimeRemaining(ownStack.moments[ownStack.moments.length - 1].expiresAtMs)}
            </span>
          )}
        </div>

        {/* Loading skeleton */}
        {loading && peerStacks.length === 0 && (
          <>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col items-center gap-1.5 shrink-0 w-[72px]">
                <div className="size-14 rounded-full riven-skeleton" />
                <div className="h-2.5 w-12 rounded riven-skeleton" />
              </div>
            ))}
          </>
        )}

        {/* Peer Moments */}
        {peerStacks.map((stack) => {
          const latest = stack.moments[stack.moments.length - 1];
          return (
            <button
              key={stack.ownerUid}
              type="button"
              onClick={() => onOpenStack(stack.ownerUid)}
              className="flex flex-col items-center gap-1.5 shrink-0 w-[72px] group focus-visible:outline-none cursor-pointer"
            >
              <div
                className={cn(
                  'size-14 rounded-full p-[2.5px] transition-transform group-hover:scale-[1.04] group-active:scale-95',
                  stack.hasUnseen
                    ? 'bg-gradient-to-tr from-[var(--riven-accent)] via-teal-400 to-emerald-300 shadow-[var(--riven-shadow-sm)]'
                    : 'bg-[var(--riven-border-strong)]/60 opacity-80'
                )}
              >
                <div className="size-full rounded-full overflow-hidden bg-[var(--riven-bg-surface)] p-[1.5px]">
                  <Avatar
                    name={stack.owner.displayName || stack.owner.username}
                    src={stack.owner.avatarUrl || undefined}
                    size="md"
                    className="size-full border-0"
                  />
                </div>
              </div>
              <span
                className={cn(
                  'text-[11px] truncate w-full text-center',
                  stack.hasUnseen
                    ? 'font-semibold text-[var(--riven-text-primary)]'
                    : 'font-normal text-[var(--riven-text-muted)]'
                )}
              >
                {stack.owner.displayName}
              </span>
              {latest && (
                <span className="text-[10px] text-[var(--riven-text-muted)] truncate w-full text-center">
                  {stack.moments.length > 1
                    ? `${stack.moments.length} updates`
                    : stack.hasUnseen
                      ? 'New'
                      : 'Seen'}
                </span>
              )}
            </button>
          );
        })}

        {!loading && peerStacks.length === 0 && (
          <div className="flex items-center px-3 py-2 text-xs text-[var(--riven-text-muted)] self-center">
            No active Moments from other members yet. Share a photo, video, or note for 24 hours.
          </div>
        )}
      </div>
    </Surface>
  );
}
