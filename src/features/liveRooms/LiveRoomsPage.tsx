import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Globe,
  Lock,
  Plus,
  Radio,
  Search,
  Users,
} from 'lucide-react';
import { PageHeader } from '../../components/shared/PageHeader';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { LIVE_ROOM_CATEGORIES } from '../../lib/validation/primitives';
import { fetchLiveRooms } from '../../services/liveRoomService';
import type { LiveRoomCapabilities, LiveRoomSummary } from '../../types/domain';
import { CreateLiveRoomModal } from './CreateLiveRoomModal';
import { useLiveRoom } from './LiveRoomContext';

type RoomsTab = 'all' | 'public' | 'community' | 'invited';

function formatScheduledTime(val: unknown): string {
  if (typeof val === 'string') {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }
  }
  return 'Scheduled';
}

export function LiveRoomsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeRoom } = useLiveRoom();

  const initialCommunity = searchParams.get('community') ?? '';
  const [tab, setTab] = useState<RoomsTab>(initialCommunity ? 'community' : 'all');
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [rooms, setRooms] = useState<LiveRoomSummary[]>([]);
  const [capabilities, setCapabilities] = useState<LiveRoomCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(searchParams.get('create') === '1');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchLiveRooms({
        tab,
        category,
        search: debouncedSearch,
        communityId: tab === 'community' && initialCommunity ? initialCommunity : undefined,
      });
      setRooms(res.rooms);
      setCapabilities(res.capabilities);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live rooms.');
    } finally {
      setLoading(false);
    }
  }, [category, debouncedSearch, initialCommunity, tab]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const liveRooms = rooms.filter((r) => r.room.status === 'live');
  const scheduledRooms = rooms.filter((r) => r.room.status === 'scheduled');
  const endedRooms = rooms.filter((r) => r.room.status === 'ended');

  const renderCard = (entry: LiveRoomSummary) => {
    const { room, hostSummary, isInvited } = entry;
    const isCurrent = activeRoom?.id === room.id;
    const VisibilityIcon =
      room.visibility === 'private' ? Lock : room.visibility === 'community' ? Users : Globe;

    return (
      <button
        key={room.id}
        type="button"
        onClick={() => navigate(`/rooms/${room.id}`)}
        className="w-full text-left rounded-2xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:border-[var(--riven-border-strong)] hover:-translate-y-0.5 hover:shadow-[var(--riven-shadow-md)] transition-all overflow-hidden flex flex-col cursor-pointer"
      >
        {room.coverImageUrl && (
          <div className="h-32 w-full bg-[var(--riven-bg-subtle)] overflow-hidden">
            <img
              src={room.coverImageUrl}
              alt={room.title}
              referrerPolicy="no-referrer"
              className="size-full object-cover"
            />
          </div>
        )}
        <div className="p-4 flex-1 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--riven-text-muted)]">
            <span className="inline-flex items-center gap-1.5 truncate">
              <VisibilityIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="capitalize truncate">
                {room.visibility === 'community' && room.communityName
                  ? room.communityName
                  : room.visibility}
              </span>
              <span>·</span>
              <span className="truncate">{room.category}</span>
            </span>
            {room.status === 'live' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--riven-accent)] shrink-0">
                <span className="relative flex size-2" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--riven-accent)] opacity-60" />
                  <span className="relative inline-flex size-2 rounded-full bg-[var(--riven-accent)]" />
                </span>
                Live
              </span>
            ) : room.status === 'scheduled' ? (
              <span className="inline-flex items-center gap-1 text-[var(--riven-text-secondary)] shrink-0">
                <Calendar className="size-3.5" aria-hidden="true" />
                {formatScheduledTime(room.scheduledAt)}
              </span>
            ) : (
              <span className="shrink-0">Ended</span>
            )}
          </div>

          <div>
            <h3 className="text-base font-semibold text-[var(--riven-text-primary)] line-clamp-1">
              {room.title}
            </h3>
            {room.description && (
              <p className="mt-1 text-xs text-[var(--riven-text-secondary)] line-clamp-2 leading-relaxed">
                {room.description}
              </p>
            )}
          </div>

          <div className="mt-auto pt-2.5 border-t border-[var(--riven-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Avatar
                name={hostSummary?.displayName ?? 'Host'}
                src={hostSummary?.avatarUrl ?? ''}
                size="sm"
              />
              <span className="text-xs text-[var(--riven-text-secondary)] truncate">
                {hostSummary?.displayName ?? 'Host'}
              </span>
            </div>
            <span className="text-xs text-[var(--riven-text-muted)] tabular-nums shrink-0">
              {room.status === 'live'
                ? `${room.activeParticipantUids.length}/${room.participantLimit} listening`
                : isInvited
                ? 'Invited'
                : isCurrent
                ? 'Joined'
                : `Limit ${room.participantLimit}`}
            </span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-8">
      <PageHeader
        title="Live Rooms"
        subtitle="Drop into real-time public, community, or private audio conversations. Listening is open to eligible members; speaking follows each room's moderation policy."
        action={
          <Button
            variant="primary"
            leftIcon={<Plus className="size-4" />}
            onClick={() => setCreateOpen(true)}
            className="min-h-[42px]"
          >
            Create room
          </Button>
        }
      />

      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] overflow-x-auto max-w-full no-scrollbar scroll-fade-r pr-4 sm:pr-1">
            {(
              [
                { id: 'all', label: 'All Rooms' },
                { id: 'public', label: 'Public' },
                { id: 'community', label: 'Community' },
                { id: 'invited', label: 'Invited & Hosting' },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id !== 'community' && initialCommunity) {
                      const next = new URLSearchParams(searchParams);
                      next.delete('community');
                      setSearchParams(next, { replace: true });
                    }
                  }}
                  className={`relative z-0 min-h-[34px] px-3 rounded-[var(--riven-radius-sm)] text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--riven-text-primary)] font-semibold'
                      : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="rooms-tab-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 -z-10 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] border border-[var(--riven-border)]"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="size-4 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rooms..."
              className="w-full min-h-[40px] rounded-xl border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] pl-9 pr-3 text-sm text-[var(--riven-text-primary)] hover:border-[var(--riven-border-strong)] focus:outline-none focus:border-[var(--riven-accent)] transition-colors"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pr-6 no-scrollbar scroll-fade-r">
          {['All', ...LIVE_ROOM_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[34px] px-3 rounded-full text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                category === cat
                  ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                  : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <Surface subtle className="text-sm text-[var(--riven-danger)]">
          {error}
        </Surface>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 rounded-2xl border border-[var(--riven-border)] riven-skeleton"
            />
          ))}
        </div>
      ) : rooms.length === 0 ? (
        <Surface className="text-center py-12 space-y-3">
          <div className="size-11 rounded-2xl bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] flex items-center justify-center mx-auto">
            <Radio className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              No rooms match your view yet
            </h2>
            <p className="mt-1 text-sm text-[var(--riven-text-muted)] max-w-md mx-auto">
              Start a public session, host a discussion for one of your communities, or schedule a private audio room.
            </p>
          </div>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            Create your first room
          </Button>
        </Surface>
      ) : (
        <div className="space-y-8">
          {liveRooms.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--riven-text-primary)] flex items-center gap-2">
                <Radio className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
                Live now ({liveRooms.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {liveRooms.map(renderCard)}
              </div>
            </section>
          )}

          {scheduledRooms.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--riven-text-primary)] flex items-center gap-2">
                <Calendar className="size-4 text-[var(--riven-text-muted)]" aria-hidden="true" />
                Upcoming scheduled ({scheduledRooms.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {scheduledRooms.map(renderCard)}
              </div>
            </section>
          )}

          {endedRooms.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--riven-text-muted)]">
                Recent ended sessions ({endedRooms.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 opacity-85">
                {endedRooms.map(renderCard)}
              </div>
            </section>
          )}
        </div>
      )}

      <CreateLiveRoomModal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          if (searchParams.get('create')) {
            const next = new URLSearchParams(searchParams);
            next.delete('create');
            setSearchParams(next, { replace: true });
          }
        }}
        capabilities={capabilities}
        defaultCommunityId={initialCommunity || undefined}
        onCreated={(room) => {
          navigate(`/rooms/${room.id}`);
        }}
      />
    </div>
  );
}
