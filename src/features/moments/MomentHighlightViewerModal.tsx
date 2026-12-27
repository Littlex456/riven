import { useEffect, useRef, useState } from 'react';
import { Film, Music2, Pencil, Pin, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/utilities/cn';
import {
  deleteMomentHighlight,
  renameMomentHighlight,
} from '../../services/momentHighlightService';
import type { MomentHighlight } from '../../types/domain';
import { getMomentTextTheme } from './momentThemes';

interface MomentHighlightViewerModalProps {
  highlight: MomentHighlight | null;
  ownerDisplayName: string;
  ownerUsername: string;
  ownerAvatarUrl: string;
  isOwner: boolean;
  onClose: () => void;
  onRenamed: (id: string, nextTitle: string) => void;
  onDeleted: (id: string) => void;
}

export function MomentHighlightViewerModal({
  highlight,
  ownerDisplayName,
  ownerUsername,
  ownerAvatarUrl,
  isOwner,
  onClose,
  onRenamed,
  onDeleted,
}: MomentHighlightViewerModalProps) {
  const [muted, setMuted] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!highlight) return;
    setError(null);
    setMuted(false);
  }, [highlight?.id]);

  useEffect(() => {
    const aud = audioRef.current;
    if (!aud || !highlight?.audioDataUrl) return;
    aud.muted = muted;
    void aud.play().catch(() => {
      // Autoplay might require tap
    });
    return () => {
      aud.pause();
    };
  }, [highlight?.id, highlight?.audioDataUrl, muted]);

  useEffect(() => {
    if (!highlight) return;
    const onKey = (e: KeyboardEvent) => {
      if (renameOpen) return;
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [highlight, renameOpen, onClose]);

  if (!highlight) return null;

  const textTheme = getMomentTextTheme(highlight.textTheme);
  const savedDate = highlight.originalPublishedAtMs
    ? new Date(highlight.originalPublishedAtMs).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Saved Highlight';

  const handleRename = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await renameMomentHighlight(highlight.id, renameValue);
      onRenamed(highlight.id, next);
      setRenameOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename highlight.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnpin = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteMomentHighlight(highlight.id);
      onDeleted(highlight.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove highlight.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Highlight: ${highlight.title}`}
    >
      <div className="w-full max-w-2xl mx-auto px-3 sm:px-5 pt-4 pb-2 flex items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar
            name={ownerDisplayName || ownerUsername}
            src={ownerAvatarUrl || undefined}
            size="sm"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate inline-flex items-center gap-1.5">
              <Pin className="size-3.5 text-emerald-300 shrink-0" />
              <span className="truncate">{highlight.title}</span>
            </p>
            <p className="text-[11px] text-white/70 truncate">
              @{ownerUsername} · Pinned {savedDate}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {highlight.audioDataUrl && (
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute highlight audio' : 'Mute highlight audio'}
              className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
            >
              {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
          )}
          {isOwner && (
            <>
              <button
                type="button"
                onClick={() => {
                  setRenameValue(highlight.title);
                  setRenameOpen(true);
                }}
                aria-label="Rename highlight"
                className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
              >
                <Pencil className="size-4" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUnpin()}
                aria-label="Unpin highlight"
                className="min-h-[40px] min-w-[40px] rounded-full hover:bg-rose-500/25 text-rose-300 inline-flex items-center justify-center"
              >
                <Trash2 className="size-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close highlight"
            className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-0 w-full max-w-2xl mx-auto px-3 sm:px-5 pb-8 flex items-center justify-center">
        {highlight.contentType === 'text' ? (
          <div
            className={cn(
              'w-full h-full max-h-[70vh] rounded-2xl p-8 sm:p-12 flex items-center justify-center text-center shadow-2xl',
              textTheme.backgroundClass
            )}
          >
            <p className={cn('text-2xl sm:text-3xl font-semibold whitespace-pre-wrap break-words leading-relaxed', textTheme.textClass)}>
              {highlight.textContent}
            </p>
          </div>
        ) : highlight.mediaDataUrl || highlight.thumbnailDataUrl ? (
          <img
            src={highlight.mediaDataUrl || highlight.thumbnailDataUrl}
            alt={highlight.caption || highlight.title}
            className="max-h-[70vh] w-auto max-w-full object-contain rounded-2xl"
          />
        ) : (
          <div className="w-full max-w-md aspect-[4/5] rounded-2xl bg-neutral-900 border border-white/10 flex flex-col items-center justify-center gap-2 text-white/70">
            <Film className="size-8" />
            <p className="text-xs">Video Moment preview saved</p>
          </div>
        )}

        {highlight.audioDataUrl && (
          <>
            <audio ref={audioRef} src={highlight.audioDataUrl} loop muted={muted} />
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="absolute top-3 left-5 px-3 py-1.5 rounded-full bg-black/70 text-[11px] font-medium text-white inline-flex items-center gap-1.5"
            >
              <Music2 className="size-3.5 text-emerald-300" />
              <span className="truncate max-w-[200px]">{highlight.audioTitle || 'Audio clip'}</span>
            </button>
          </>
        )}

        {highlight.caption && highlight.contentType !== 'text' && (
          <div className="absolute bottom-10 left-5 right-5 flex justify-center pointer-events-none">
            <p className="max-w-lg px-4 py-2 rounded-xl bg-black/70 backdrop-blur-xs text-xs sm:text-sm text-white text-center">
              {highlight.caption}
            </p>
          </div>
        )}
      </div>

      {error && (
        <p className="text-center text-xs text-rose-300 pb-4">{error}</p>
      )}

      <Dialog
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="Rename Highlight"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setRenameOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => void handleRename()}
            >
              Save title
            </Button>
          </div>
        }
      >
        <input
          type="text"
          value={renameValue}
          maxLength={48}
          onChange={(e) => setRenameValue(e.target.value)}
          className="w-full min-h-[42px] px-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-sm text-[var(--riven-text-primary)]"
        />
      </Dialog>
    </div>
  );
}
