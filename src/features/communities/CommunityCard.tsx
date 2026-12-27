import { useState } from 'react';
import { Lock, Users, X } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import type { CommunityDiscoveryCard } from '../../types/domain';

export interface CommunityCardProps {
  community: CommunityDiscoveryCard;
  busy?: boolean;
  onOpen: (communityId: string) => void;
  onJoin?: (community: CommunityDiscoveryCard) => void;
  onRequest?: (community: CommunityDiscoveryCard) => void;
  onDismiss?: (communityId: string) => void;
}

export function CommunityCard({
  community,
  busy = false,
  onOpen,
  onJoin,
  onRequest,
  onDismiss,
}: CommunityCardProps) {
  const [imgBroken, setImgBroken] = useState(false);
  const initials = community.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'R';

  const activityText =
    typeof community.activityCount === 'number' && community.activityCount > 0
      ? `${community.activityCount} ${community.activityCount === 1 ? 'post' : 'posts'}`
      : 'New space';

  return (
    <Surface
      padding="none"
      className="flex flex-col justify-between h-full overflow-hidden hover:border-[var(--riven-border-strong)] hover:-translate-y-0.5 hover:shadow-[var(--riven-shadow-md)] transition-all duration-200"
    >
      <div
        aria-hidden="true"
        className="h-12 w-full bg-gradient-to-br from-[var(--riven-accent-soft)] via-[var(--riven-bg-subtle)] to-[var(--riven-bg-surface)] border-b border-[var(--riven-border-hairline)]"
      />
      <div className="px-4 sm:px-5 pb-4 -mt-6 flex flex-col gap-3 min-w-0 flex-1">
        {community.recommendationReason && (
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--riven-accent)] pt-8 -mb-1">
            <span className="truncate font-medium">{community.recommendationReason}</span>
            {onDismiss && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss(community.id);
                }}
                aria-label={`Dismiss recommendation for ${community.name}`}
                className="p-1 -mr-1 rounded-full text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer shrink-0"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="flex items-end gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpen(community.id)}
            className="size-12 rounded-[var(--riven-radius-md)] overflow-hidden bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] shrink-0 inline-flex items-center justify-center font-bold text-sm ring-4 ring-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] cursor-pointer"
            aria-label={`Open ${community.name}`}
          >
            {community.imageUrl && !imgBroken ? (
              <img
                src={community.imageUrl}
                alt={community.name}
                referrerPolicy="no-referrer"
                loading="lazy"
                onError={() => setImgBroken(true)}
                className="size-full object-cover"
              />
            ) : (
              <span>{initials}</span>
            )}
          </button>

          <div className="min-w-0 flex-1 pb-0.5">
            <button
              type="button"
              onClick={() => onOpen(community.id)}
              className="text-left text-sm font-semibold text-[var(--riven-text-primary)] hover:underline truncate block w-full cursor-pointer"
            >
              {community.name}
            </button>
            <p className="mt-0.5 text-xs text-[var(--riven-text-muted)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>{community.category}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 capitalize">
                {community.visibility === 'private' && <Lock className="size-3" aria-hidden="true" />}
                {community.visibility}
              </span>
            </p>
          </div>
        </div>

        <p className="text-xs text-[var(--riven-text-secondary)] line-clamp-2 leading-relaxed">
          {community.description || 'Topic-based community space on RIVEN.'}
        </p>
      </div>

      <div className="px-4 sm:px-5 py-3 border-t border-[var(--riven-border-hairline)] bg-[var(--riven-bg-subtle)]/35 flex items-center justify-between gap-2">
        <div className="text-xs text-[var(--riven-text-muted)] tabular-nums inline-flex items-center gap-1.5 min-w-0 truncate">
          <Users className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{community.memberCount}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{activityText}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {community.isBanned ? (
            <span className="text-xs font-medium text-[var(--riven-danger)]">Restricted</span>
          ) : community.isMember ? (
            <Button variant="secondary" size="sm" onClick={() => onOpen(community.id)}>
              {community.myRole && community.myRole !== 'member' ? `Open (${community.myRole})` : 'Open'}
            </Button>
          ) : community.pendingRequest ? (
            <Button variant="ghost" size="sm" onClick={() => onOpen(community.id)}>
              Pending
            </Button>
          ) : community.visibility === 'public' ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => onOpen(community.id)}>
                View
              </Button>
              {onJoin && (
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy}
                  onClick={() => onJoin(community)}
                >
                  Join
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              onClick={() => (onRequest ? onRequest(community) : onOpen(community.id))}
            >
              Request
            </Button>
          )}
        </div>
      </div>
    </Surface>
  );
}
