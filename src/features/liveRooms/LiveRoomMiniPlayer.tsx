import { useLocation, useNavigate } from 'react-router-dom';
import { Mic, MicOff, PhoneOff, Radio } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { useLiveRoom } from './LiveRoomContext';

export function LiveRoomMiniPlayer() {
  const { activeRoom, activeRole, audioState, toggleMute, leaveRoom } = useLiveRoom();
  const location = useLocation();
  const navigate = useNavigate();

  if (!activeRoom) return null;
  if (location.pathname === `/rooms/${activeRoom.id}`) return null;

  const canSpeak = activeRole === 'host' || activeRole === 'co_host' || activeRole === 'speaker';

  return (
    <div
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 right-3 left-3 lg:left-auto lg:w-[360px] z-40 rounded-2xl border border-[var(--riven-border-strong)] bg-[var(--riven-bg-surface)]/95 backdrop-blur-md shadow-[var(--riven-shadow-md)] px-3.5 py-2.5 flex items-center gap-3"
      role="region"
      aria-label="Active live room audio controls"
    >
      <button
        type="button"
        onClick={() => navigate(`/rooms/${activeRoom.id}`)}
        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
      >
        <span className="size-9 rounded-xl bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] flex items-center justify-center shrink-0">
          <Radio className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-[var(--riven-text-primary)] truncate">
            {activeRoom.title}
          </span>
          <span className="block text-xs text-[var(--riven-text-muted)] tabular-nums truncate">
            Live · {activeRoom.activeParticipantUids.length} listening ·{' '}
            {canSpeak ? (audioState.audioMuted ? 'Muted' : 'Mic live') : 'Listener'}
          </span>
        </span>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        {canSpeak && (
          <Button
            variant={audioState.audioMuted ? 'secondary' : 'primary'}
            size="sm"
            onClick={() => void toggleMute()}
            aria-label={audioState.audioMuted ? 'Unmute microphone' : 'Mute microphone'}
            className="min-w-[40px] min-h-[40px] px-2"
          >
            {audioState.audioMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
          </Button>
        )}
        <Button
          variant="danger"
          size="sm"
          onClick={() => void leaveRoom()}
          aria-label="Leave live room"
          className="min-w-[40px] min-h-[40px] px-2"
        >
          <PhoneOff className="size-4" />
        </Button>
      </div>
    </div>
  );
}
