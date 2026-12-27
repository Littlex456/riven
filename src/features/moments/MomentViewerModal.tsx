import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Flag,
  Music2,
  Pause,
  Pin,
  Play,
  RefreshCw,
  Send,
  ShieldBan,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useGestures } from '../../app/providers/GestureProvider';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/utilities/cn';
import { MOMENT_REACTION_EMOJIS } from '../../lib/validation/primitives';
import { blockUserAccount, submitAbuseReport } from '../../services/discoveryService';
import {
  normalizeHighlightTitle,
  pinMomentToHighlights,
} from '../../services/momentHighlightService';
import {
  deleteMoment,
  formatMomentRelativeTime,
  formatMomentTimeRemaining,
  loadMomentMediaUrl,
  markMomentViewed,
  reactToMoment,
  replyToMomentViaMessaging,
  verifyMomentAvailability,
} from '../../services/momentService';
import type { MomentAuthorStack, PublicUser } from '../../types/domain';
import { getMomentTextTheme } from './momentThemes';
import { MomentViewersDrawer } from './MomentViewersDrawer';

interface MomentViewerModalProps {
  open: boolean;
  stacks: MomentAuthorStack[];
  initialOwnerUid: string | null;
  callerProfile: PublicUser | null;
  readReceiptsEnabled: boolean;
  onClose: () => void;
  onMomentViewed: (momentId: string) => void;
  onReactionUpdated: (momentId: string, emoji: string | null, reactionCount: number) => void;
  onMomentRemoved: (momentId: string) => void;
  onBlockedOwner: (ownerUid: string) => void;
}

const STATIC_SLIDE_DURATION_MS = 6000;

export function MomentViewerModal({
  open,
  stacks,
  initialOwnerUid,
  callerProfile,
  readReceiptsEnabled,
  onClose,
  onMomentViewed,
  onReactionUpdated,
  onMomentRemoved,
  onBlockedOwner,
}: MomentViewerModalProps) {
  const navigate = useNavigate();
  const { prefs, thresholds, shouldAnimate, haptic } = useGestures();
  const [stackIdx, setStackIdx] = useState(0);
  const [itemIdx, setItemIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  const [muted, setMuted] = useState(true);
  const [progressRatio, setProgressRatio] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [reactionBurst, setReactionBurst] = useState<string | null>(null);

  // Loaded media state
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [audioUrl, setAudioUrl] = useState<string>('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [ejectionNotice, setEjectionNotice] = useState<string | null>(null);

  // Interactions state
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [interactionFeedback, setInteractionFeedback] = useState<string | null>(null);
  const [reacting, setReacting] = useState(false);

  // Sub-modals
  const [viewersOpen, setViewersOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinTitle, setPinTitle] = useState('');
  const [pinning, setPinning] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Inappropriate temporary content');
  const [reportExplanation, setReportExplanation] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stageGestureRef = useRef<{ x: number; y: number; locked: 'none' | 'x' | 'y'; moved: boolean } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  const lastStageTapRef = useRef<number>(0);
  const viewedOnceRef = useRef<Set<string>>(new Set());
  const wasOpenRef = useRef(false);

  // Initialize active stack & first unseen item only when viewer opens
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened || stacks.length === 0) return;

    const foundStackIdx = initialOwnerUid
      ? stacks.findIndex((s) => s.ownerUid === initialOwnerUid)
      : 0;
    const targetStackIdx = foundStackIdx >= 0 ? foundStackIdx : 0;
    const stack = stacks[targetStackIdx];
    const firstUnseen = stack.moments.findIndex((m) => !m.viewedByCaller);
    setStackIdx(targetStackIdx);
    setItemIdx(firstUnseen >= 0 ? firstUnseen : 0);
    setProgressRatio(0);
    setPaused(false);
    setEjectionNotice(null);
    setInteractionFeedback(null);
  }, [open, initialOwnerUid, stacks]);

  const activeStack = stacks[stackIdx] ?? null;
  const activeMoment = useMemo(
    () => activeStack?.moments[itemIdx] ?? activeStack?.moments[0] ?? null,
    [activeStack, itemIdx]
  );

  // Pause auto-advance when drawers/dialogs are open, held, or tab is hidden
  const effectivelyPaused =
    paused || holdPaused || tabHidden || viewersOpen || pinOpen || deleteConfirmOpen || reportOpen || blockConfirmOpen;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const onVis = () => setTabHidden(document.visibilityState !== 'visible');
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    };
  }, [open]);

  const goNextStack = useCallback(() => {
    setProgressRatio(0);
    if (stackIdx + 1 < stacks.length) {
      const nextStack = stacks[stackIdx + 1];
      const nextUnseen = nextStack.moments.findIndex((m) => !m.viewedByCaller);
      setStackIdx(stackIdx + 1);
      setItemIdx(nextUnseen >= 0 ? nextUnseen : 0);
      haptic('light');
      return;
    }
    onClose();
  }, [haptic, onClose, stackIdx, stacks]);

  const goPrevStack = useCallback(() => {
    if (stackIdx > 0) {
      setProgressRatio(0);
      const prevStack = stacks[stackIdx - 1];
      setStackIdx(stackIdx - 1);
      setItemIdx(Math.max(0, prevStack.moments.length - 1));
      haptic('light');
    }
  }, [haptic, stackIdx, stacks]);

  const goNext = useCallback(() => {
    if (!activeStack) {
      onClose();
      return;
    }
    setProgressRatio(0);
    if (itemIdx + 1 < activeStack.moments.length) {
      setItemIdx(itemIdx + 1);
      return;
    }
    if (stackIdx + 1 < stacks.length) {
      const nextStack = stacks[stackIdx + 1];
      const nextUnseen = nextStack.moments.findIndex((m) => !m.viewedByCaller);
      setStackIdx(stackIdx + 1);
      setItemIdx(nextUnseen >= 0 ? nextUnseen : 0);
      return;
    }
    onClose();
  }, [activeStack, itemIdx, stackIdx, stacks, onClose]);

  const goPrev = useCallback(() => {
    setProgressRatio(0);
    if (itemIdx > 0) {
      setItemIdx(itemIdx - 1);
      return;
    }
    if (stackIdx > 0) {
      const prevStack = stacks[stackIdx - 1];
      setStackIdx(stackIdx - 1);
      setItemIdx(Math.max(0, prevStack.moments.length - 1));
    }
  }, [itemIdx, stackIdx, stacks]);

  const handleMomentEjection = useCallback(
    (momentId: string, reasonText: string) => {
      setEjectionNotice(reasonText);
      onMomentRemoved(momentId);
      window.setTimeout(() => {
        setEjectionNotice(null);
      }, 2600);
    },
    [onMomentRemoved]
  );

  const loadCurrentMedia = useCallback(async () => {
    if (!open || !activeMoment) return;
    setMediaError(null);
    setReplyText('');
    setProgressRatio(0);

    if (Date.now() >= activeMoment.expiresAtMs) {
      handleMomentEjection(activeMoment.id, 'This Moment expired after 24 hours.');
      return;
    }

    if (activeMoment.contentType === 'text') {
      setMediaUrl('');
      setAudioUrl('');
      setMediaLoading(false);
      // Confirm live server authorization & non-expiration
      try {
        await verifyMomentAvailability(activeMoment.id);
        if (activeMoment.hasAudio) {
          const media = await loadMomentMediaUrl(activeMoment.id).catch(() => null);
          if (media?.audioUrl) setAudioUrl(media.audioUrl);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Moment unavailable.';
        handleMomentEjection(activeMoment.id, msg);
        return;
      }
    } else {
      setMediaLoading(true);
      setMediaUrl('');
      setAudioUrl('');
      try {
        const media = await loadMomentMediaUrl(activeMoment.id);
        setMediaUrl(media.url);
        if (media.audioUrl) setAudioUrl(media.audioUrl);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load Moment media.';
        if (
          msg.toLowerCase().includes('expired') ||
          msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('deleted')
        ) {
          handleMomentEjection(activeMoment.id, msg);
          return;
        }
        setMediaError(msg);
      } finally {
        setMediaLoading(false);
      }
    }

    if (!activeMoment.isOwner && !viewedOnceRef.current.has(activeMoment.id)) {
      viewedOnceRef.current.add(activeMoment.id);
      try {
        await markMomentViewed(activeMoment.id);
        onMomentViewed(activeMoment.id);
      } catch {
        // Non-blocking view record fallback
      }
    }
  }, [open, activeMoment?.id]);

  useEffect(() => {
    if (open && activeMoment) {
      void loadCurrentMedia();
    }
  }, [open, activeMoment?.id, loadCurrentMedia]);

  // Live 24h expiration watchdog while viewer is open
  useEffect(() => {
    if (!open || !activeMoment) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= activeMoment.expiresAtMs) {
        handleMomentEjection(activeMoment.id, 'This Moment expired after 24 hours.');
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [open, activeMoment, handleMomentEjection]);

  // Slide progress timer for Photo and Text Moments
  useEffect(() => {
    if (!open || !activeMoment || effectivelyPaused || mediaLoading || mediaError) return;
    if (activeMoment.contentType === 'video') return;

    const stepMs = 60;
    const interval = window.setInterval(() => {
      setProgressRatio((prev) => {
        const next = prev + stepMs / STATIC_SLIDE_DURATION_MS;
        if (next >= 1) {
          window.setTimeout(() => goNext(), 0);
          return 1;
        }
        return next;
      });
    }, stepMs);

    return () => window.clearInterval(interval);
  }, [open, activeMoment, effectivelyPaused, mediaLoading, mediaError, goNext]);

  // Sync video playback pause state
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (effectivelyPaused) {
      vid.pause();
    } else if (mediaUrl) {
      void vid.play().catch(() => {
        // User tap can start playback if autoplay blocked
      });
    }
  }, [effectivelyPaused, mediaUrl]);

  // Sync optional attached audio clip playback
  useEffect(() => {
    const aud = audioRef.current;
    if (!aud) return;
    aud.muted = muted;
    if (!open || effectivelyPaused || !audioUrl) {
      aud.pause();
    } else {
      void aud.play().catch(() => {
        // Browser may require tap to unmute/start audio
      });
    }
  }, [open, effectivelyPaused, audioUrl, muted]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (viewersOpen || deleteConfirmOpen || reportOpen || blockConfirmOpen) return;
      if (
        document.activeElement &&
        ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)
      ) {
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, viewersOpen, deleteConfirmOpen, reportOpen, blockConfirmOpen, onClose, goNext, goPrev]);

  if (!open || !activeStack || !activeMoment) return null;

  const textTheme = getMomentTextTheme(activeMoment.textTheme);

  const audienceLabel =
    activeMoment.audienceType === 'public'
      ? 'Public'
      : activeMoment.audienceType === 'communities'
        ? activeMoment.audienceCommunityNames[0] || 'Community'
        : 'Custom';

  const handleToggleReaction = async (emoji: string) => {
    if (reacting) return;
    setReacting(true);
    const nextEmoji = activeMoment.callerReaction === emoji ? null : emoji;
    try {
      const res = await reactToMoment(activeMoment.id, nextEmoji);
      onReactionUpdated(activeMoment.id, res.emoji, res.reactionCount);
      setInteractionFeedback(res.emoji ? `Reacted ${res.emoji}` : 'Reaction removed');
      window.setTimeout(() => setInteractionFeedback(null), 1800);
    } catch (err) {
      setInteractionFeedback(err instanceof Error ? err.message : 'Unable to react.');
    } finally {
      setReacting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callerProfile || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await replyToMomentViaMessaging({
        callerProfile,
        moment: activeMoment,
        replyText,
        readReceiptsEnabled,
      });
      setReplyText('');
      setInteractionFeedback(
        res.route === 'request'
          ? 'Sent as a Message Request.'
          : 'Reply sent to your direct chat.'
      );
      window.setTimeout(() => setInteractionFeedback(null), 2600);
    } catch (err) {
      setInteractionFeedback(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleDeleteOwnMoment = async () => {
    setDeleting(true);
    try {
      await deleteMoment(activeMoment.id);
      setDeleteConfirmOpen(false);
      onMomentRemoved(activeMoment.id);
    } catch (err) {
      setInteractionFeedback(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  const handlePinToHighlight = async () => {
    if (!callerProfile?.uid || pinning) return;
    setPinning(true);
    try {
      await pinMomentToHighlights({
        ownerUid: callerProfile.uid,
        moment: activeMoment,
        title: pinTitle,
        resolvedMediaUrl: mediaUrl,
        resolvedAudioUrl: audioUrl,
      });
      setPinOpen(false);
      setPinTitle('');
      setInteractionFeedback('Pinned to your profile Highlights.');
      window.setTimeout(() => setInteractionFeedback(null), 2600);
    } catch (err) {
      setInteractionFeedback(err instanceof Error ? err.message : 'Could not pin highlight.');
    } finally {
      setPinning(false);
    }
  };

  const handleReportMoment = async () => {
    if (!callerProfile?.uid || submittingReport) return;
    setSubmittingReport(true);
    try {
      await submitAbuseReport({
        reporterUid: callerProfile.uid,
        reportedUid: activeMoment.ownerUid,
        reason: reportReason,
        explanation:
          reportExplanation.trim() || 'Reported inappropriate temporary Moment content.',
        referenceType: 'moment',
        referenceId: activeMoment.id,
      });
      setReportOpen(false);
      setReportExplanation('');
      setInteractionFeedback('Report submitted. Thank you for helping keep RIVEN safe.');
    } catch (err) {
      setInteractionFeedback(err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleBlockOwner = async () => {
    if (!callerProfile?.uid || blocking) return;
    setBlocking(true);
    try {
      await blockUserAccount(
        callerProfile.uid,
        activeMoment.ownerUid,
        'Blocked from Moments viewer'
      );
      setBlockConfirmOpen(false);
      onBlockedOwner(activeMoment.ownerUid);
      onClose();
    } catch (err) {
      setInteractionFeedback(err instanceof Error ? err.message : 'Unable to block user.');
    } finally {
      setBlocking(false);
    }
  };

  const closeFade = dragOffset.y > 0 ? Math.max(0.35, 1 - dragOffset.y / 320) : 1;
  const closeScale = dragOffset.y > 0 ? Math.max(0.86, 1 - dragOffset.y / 900) : 1;

  const openCreatorProfile = () => {
    if (!activeStack.owner.username) return;
    haptic('light');
    onClose();
    navigate(`/u/${activeStack.owner.username}`);
  };

  return (
    <div
      className="fixed inset-0 z-50 text-white flex flex-col select-none"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${(0.95 * closeFade).toFixed(2)})`,
        transition: isDragging || !shouldAnimate ? 'none' : 'background-color 180ms ease',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing Moment by ${activeStack.owner.displayName}`}
    >
      {/* Top Progress Segments & Author Header */}
      <div className="w-full max-w-2xl mx-auto px-3 sm:px-5 pt-3 pb-2 flex flex-col gap-2.5 z-10">
        <div className="flex items-center gap-1.5">
          {activeStack.moments.map((m, idx) => {
            const pct = idx < itemIdx ? 100 : idx === itemIdx ? Math.round(progressRatio * 100) : 0;
            return (
              <div key={m.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-white transition-[width] duration-75"
                  style={{ width: `${pct}%` }}
                />
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              name={activeStack.owner.displayName || activeStack.owner.username}
              src={activeStack.owner.avatarUrl || undefined}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-semibold text-white truncate">
                  {activeStack.owner.displayName}
                </p>
                <span className="text-xs text-white/70 truncate">@{activeStack.owner.username}</span>
              </div>
              <p className="text-[11px] text-white/75 flex items-center gap-1.5 truncate">
                <span>{formatMomentRelativeTime(activeMoment.publishedAtMs, nowMs)}</span>
                <span>·</span>
                <span>{audienceLabel}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  {formatMomentTimeRemaining(activeMoment.expiresAtMs, nowMs)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {(activeMoment.contentType === 'video' || (activeMoment.hasAudio && Boolean(audioUrl))) && (
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
              >
                {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Resume' : 'Pause'}
              className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
            >
              {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
            </button>
            {activeMoment.isOwner ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPinTitle(normalizeHighlightTitle('', activeMoment));
                    setPinOpen(true);
                  }}
                  aria-label="Pin to profile Highlights"
                  title="Pin to Highlights"
                  className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 text-emerald-200 inline-flex items-center justify-center"
                >
                  <Pin className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewersOpen(true)}
                  aria-label="View Moment viewers"
                  className="min-h-[40px] px-2.5 rounded-full hover:bg-white/15 inline-flex items-center gap-1 text-xs font-medium"
                >
                  <Eye className="size-4" />
                  <span>{activeMoment.viewerCount ?? 0}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen(true)}
                  aria-label="Delete this Moment"
                  className="min-h-[40px] min-w-[40px] rounded-full hover:bg-rose-500/25 text-rose-300 inline-flex items-center justify-center"
                >
                  <Trash2 className="size-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  aria-label="Report Moment"
                  className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
                >
                  <Flag className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setBlockConfirmOpen(true)}
                  aria-label="Block user"
                  className="min-h-[40px] min-w-[40px] rounded-full hover:bg-rose-500/25 text-rose-300 inline-flex items-center justify-center"
                >
                  <ShieldBan className="size-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Moments viewer"
              className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 inline-flex items-center justify-center"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Media / Text Stage */}
      <div
        className="relative flex-1 min-h-0 w-full max-w-2xl mx-auto px-3 sm:px-5 flex items-center justify-center overflow-hidden"
        style={{
          transform:
            dragOffset.x !== 0 || dragOffset.y !== 0
              ? `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(${closeScale})`
              : undefined,
          transition:
            isDragging || !shouldAnimate ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onTouchStart={(e) => {
          if (!prefs.enabled || !prefs.momentsGesturesEnabled || e.touches.length !== 1) return;
          if ((e.target as Element)?.closest('button, input, textarea, a')) return;
          const t = e.touches[0];
          if (t.clientX < thresholds.edgeGuardPx || t.clientX > window.innerWidth - thresholds.edgeGuardPx) {
            return;
          }
          stageGestureRef.current = { x: t.clientX, y: t.clientY, locked: 'none', moved: false };
          holdTriggeredRef.current = false;
          if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = window.setTimeout(() => {
            holdTimerRef.current = null;
            holdTriggeredRef.current = true;
            setHoldPaused(true);
            haptic('light');
          }, 220);
        }}
        onTouchMove={(e) => {
          const st = stageGestureRef.current;
          if (!st || e.touches.length !== 1) return;
          const t = e.touches[0];
          const dx = t.clientX - st.x;
          const dy = t.clientY - st.y;
          if (Math.hypot(dx, dy) > thresholds.moveSlopPx) {
            st.moved = true;
            if (holdTimerRef.current !== null) {
              window.clearTimeout(holdTimerRef.current);
              holdTimerRef.current = null;
            }
          }
          if (holdTriggeredRef.current) return;
          if (st.locked === 'none' && st.moved) {
            st.locked = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
          }
          if (st.locked === 'x') {
            setIsDragging(true);
            setDragOffset({ x: Math.max(-150, Math.min(150, dx * 0.85)), y: 0 });
          } else if (st.locked === 'y') {
            setIsDragging(true);
            setDragOffset({ x: 0, y: Math.max(-120, Math.min(200, dy * 0.85)) });
          }
        }}
        onTouchEnd={(e) => {
          if (holdTimerRef.current !== null) {
            window.clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          const wasHold = holdTriggeredRef.current;
          holdTriggeredRef.current = false;
          if (wasHold) {
            setHoldPaused(false);
          }

          const st = stageGestureRef.current;
          stageGestureRef.current = null;
          const finalDrag = dragOffset;
          setIsDragging(false);
          setDragOffset({ x: 0, y: 0 });

          if (!st || wasHold) return;

          if (st.locked === 'x') {
            if (finalDrag.x < -thresholds.swipeTriggerPx) goNextStack();
            else if (finalDrag.x > thresholds.swipeTriggerPx) goPrevStack();
            return;
          }

          if (st.locked === 'y') {
            if (finalDrag.y > thresholds.swipeTriggerPx + 16) {
              haptic('light');
              onClose();
            } else if (finalDrag.y < -thresholds.swipeTriggerPx && !activeMoment.isOwner) {
              openCreatorProfile();
            }
            return;
          }

          // Quick tap: double-tap reacts, single center tap pauses/resumes
          if (!st.moved && prefs.momentsGesturesEnabled) {
            const now = Date.now();
            if (now - lastStageTapRef.current <= thresholds.doubleTapMs && !activeMoment.isOwner) {
              lastStageTapRef.current = 0;
              const emoji = prefs.quickReactionEmoji || '❤️';
              if (!reacting) {
                void handleToggleReaction(emoji);
                setReactionBurst(emoji);
                haptic('success');
                window.setTimeout(() => setReactionBurst(null), 600);
              }
              return;
            }
            lastStageTapRef.current = now;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = (e.changedTouches[0]?.clientX ?? rect.left + rect.width / 2) - rect.left;
            if (relX > rect.width * 0.25 && relX < rect.width * 0.75) {
              setPaused((p) => !p);
            }
          }
        }}
        onTouchCancel={() => {
          if (holdTimerRef.current !== null) {
            window.clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          holdTriggeredRef.current = false;
          setHoldPaused(false);
          stageGestureRef.current = null;
          setIsDragging(false);
          setDragOffset({ x: 0, y: 0 });
        }}
        onDoubleClick={() => {
          if (!prefs.enabled || !prefs.momentsGesturesEnabled || activeMoment.isOwner || reacting) return;
          const emoji = prefs.quickReactionEmoji || '❤️';
          void handleToggleReaction(emoji);
          setReactionBurst(emoji);
          haptic('success');
          window.setTimeout(() => setReactionBurst(null), 600);
        }}
      >
        {reactionBurst && (
          <div
            className={cn(
              'pointer-events-none absolute inset-0 z-30 flex items-center justify-center text-6xl drop-shadow-lg',
              shouldAnimate && 'animate-bounce'
            )}
            aria-hidden="true"
          >
            {reactionBurst}
          </div>
        )}
        {ejectionNotice ? (
          <div className="max-w-sm rounded-2xl bg-neutral-900 border border-white/15 p-6 text-center flex flex-col items-center gap-3">
            <Clock className="size-7 text-amber-300" />
            <p className="text-sm font-medium text-white">{ejectionNotice}</p>
            <Button variant="primary" size="sm" onClick={goNext}>
              Continue
            </Button>
          </div>
        ) : activeMoment.contentType === 'text' ? (
          <div
            className={cn(
              'w-full h-full max-h-[68vh] rounded-2xl p-8 sm:p-12 flex items-center justify-center text-center shadow-2xl',
              textTheme.backgroundClass
            )}
          >
            <p className={cn('text-2xl sm:text-3xl font-semibold whitespace-pre-wrap break-words leading-relaxed', textTheme.textClass)}>
              {activeMoment.textContent}
            </p>
          </div>
        ) : mediaError ? (
          <div className="max-w-sm rounded-2xl bg-neutral-900 border border-white/15 p-6 text-center flex flex-col items-center gap-3">
            <p className="text-sm text-rose-200">{mediaError}</p>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="size-3.5" />}
              onClick={() => void loadCurrentMedia()}
            >
              Retry loading media
            </Button>
          </div>
        ) : mediaLoading || !mediaUrl ? (
          <div className="relative w-full h-full max-h-[68vh] flex items-center justify-center rounded-2xl overflow-hidden bg-neutral-900">
            {activeMoment.thumbnailDataUrl && (
              <img
                src={activeMoment.thumbnailDataUrl}
                alt="Loading Moment"
                className="max-h-full w-auto object-contain blur-sm opacity-60"
              />
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/35">
              <RefreshCw className="size-6 animate-spin text-white" />
              <span className="text-xs text-white/80">Loading temporary media...</span>
            </div>
          </div>
        ) : activeMoment.contentType === 'photo' ? (
          <img
            src={mediaUrl}
            alt={activeMoment.caption || `Photo Moment by ${activeStack.owner.displayName}`}
            className="max-h-[68vh] w-auto max-w-full object-contain rounded-2xl"
          />
        ) : (
          <video
            ref={videoRef}
            src={mediaUrl}
            autoPlay
            playsInline
            muted={muted}
            onTimeUpdate={(e) => {
              const vid = e.currentTarget;
              if (vid.duration && Number.isFinite(vid.duration)) {
                setProgressRatio(Math.min(1, vid.currentTime / vid.duration));
              }
            }}
            onEnded={goNext}
            onError={() => setMediaError('Video playback failed. Tap Retry to reload.')}
            className="max-h-[68vh] w-auto max-w-full rounded-2xl bg-black"
          />
        )}

        {/* Attached Audio Clip Badge & Hidden Player */}
        {activeMoment.hasAudio && audioUrl && !ejectionNotice && (
          <>
            <audio ref={audioRef} src={audioUrl} loop muted={muted} />
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="absolute top-3 left-5 z-20 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/80 backdrop-blur-xs text-[11px] font-medium text-white inline-flex items-center gap-1.5 max-w-[75%]"
            >
              <Music2 className="size-3.5 text-emerald-300 shrink-0" />
              <span className="truncate">{activeMoment.audioTitle || 'Audio clip'}</span>
              <span className="text-white/60 shrink-0">{muted ? '· Tap to unmute' : '· Playing'}</span>
            </button>
          </>
        )}

        {/* Caption overlay */}
        {activeMoment.contentType !== 'text' && activeMoment.caption && !mediaError && !ejectionNotice && (
          <div className="absolute bottom-3 left-5 right-5 pointer-events-none flex justify-center">
            <p className="max-w-lg px-4 py-2 rounded-xl bg-black/70 backdrop-blur-xs text-xs sm:text-sm text-white text-center">
              {activeMoment.caption}
            </p>
          </div>
        )}

        {/* Desktop Prev / Next controls */}
        {(stackIdx > 0 || itemIdx > 0) && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous Moment"
            className="hidden sm:inline-flex absolute left-2 top-1/2 -translate-y-1/2 size-11 rounded-full bg-black/55 hover:bg-black/80 text-white items-center justify-center transition-colors"
          >
            <ChevronLeft className="size-5" />
          </button>
        )}
        <button
          type="button"
          onClick={goNext}
          aria-label="Next Moment"
          className="hidden sm:inline-flex absolute right-2 top-1/2 -translate-y-1/2 size-11 rounded-full bg-black/55 hover:bg-black/80 text-white items-center justify-center transition-colors"
        >
          <ChevronRight className="size-5" />
        </button>

        {/* Mobile Edge Tap Zones */}
        <button
          type="button"
          onClick={goPrev}
          aria-label="Tap left for previous Moment"
          className="sm:hidden absolute inset-y-0 left-0 w-1/4 bg-transparent"
        />
        <button
          type="button"
          onClick={goNext}
          aria-label="Tap right for next Moment"
          className="sm:hidden absolute inset-y-0 right-0 w-1/4 bg-transparent"
        />
      </div>

      {/* Bottom Reactions & Reply Controls */}
      <div className="w-full max-w-2xl mx-auto px-3 sm:px-5 pt-2 pb-4 pb-safe flex flex-col gap-2.5 z-10">
        {interactionFeedback && (
          <p className="text-center text-xs text-emerald-300 font-medium">{interactionFeedback}</p>
        )}

        {!activeMoment.isOwner && (
          <div className="flex items-center justify-center gap-2">
            {MOMENT_REACTION_EMOJIS.map((emoji) => {
              const selected = activeMoment.callerReaction === emoji;
              return (
                <button
                  key={emoji}
                  type="button"
                  disabled={reacting}
                  onClick={() => void handleToggleReaction(emoji)}
                  aria-label={`React with ${emoji}`}
                  className={cn(
                    'min-h-[40px] min-w-[40px] rounded-full text-lg inline-flex items-center justify-center transition-transform active:scale-90',
                    selected
                      ? 'bg-white/25 ring-2 ring-white scale-105'
                      : 'bg-white/10 hover:bg-white/20'
                  )}
                >
                  {emoji}
                </button>
              );
            })}
          </div>
        )}

        {activeMoment.canReply ? (
          <form onSubmit={(e) => void handleSendReply(e)} className="flex items-center gap-2">
            <input
              type="text"
              value={replyText}
              onFocus={() => setPaused(true)}
              onChange={(e) => setReplyText(e.target.value)}
              maxLength={400}
              placeholder={
                activeMoment.replyRoute === 'request'
                  ? `Send message request to ${activeStack.owner.displayName}...`
                  : `Reply to ${activeStack.owner.displayName}...`
              }
              className="flex-1 min-h-[44px] px-4 rounded-full bg-white/12 border border-white/20 text-sm text-white placeholder:text-white/60 focus:outline-none focus:border-white/50"
            />
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!replyText.trim() || sendingReply}
              loading={sendingReply}
              className="rounded-full min-w-[44px]"
              aria-label="Send reply"
            >
              <Send className="size-4" />
            </Button>
          </form>
        ) : (
          !activeMoment.isOwner &&
          activeMoment.replyDisabledReason && (
            <p className="text-center text-xs text-white/60">{activeMoment.replyDisabledReason}</p>
          )
        )}
      </div>

      {/* Owner-only Viewers Drawer */}
      <MomentViewersDrawer
        open={viewersOpen}
        moment={activeMoment}
        onClose={() => setViewersOpen(false)}
        onExpired={(expiredId) => handleMomentEjection(expiredId, 'Moment expired after 24 hours.')}
      />

      {/* Pin to Highlights Dialog */}
      <Dialog
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title="Pin to Profile Highlights"
        description="Keep a saved copy of this Moment on your profile past its 24-hour expiration."
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPinOpen(false)}
              disabled={pinning}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={pinning}
              leftIcon={<Pin className="size-3.5" />}
              onClick={() => void handlePinToHighlight()}
            >
              Pin Highlight
            </Button>
          </div>
        }
      >
        <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--riven-text-primary)]">
          Highlight title
          <input
            type="text"
            value={pinTitle}
            maxLength={48}
            onChange={(e) => setPinTitle(e.target.value)}
            placeholder="e.g. Weekend trip, Launch day..."
            className="w-full min-h-[42px] px-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
          />
        </label>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        title="Delete Moment now?"
        description="This immediately removes your Moment, temporary media, reactions, and viewer list."
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleDeleteOwnMoment()}
            >
              Delete Moment
            </Button>
          </div>
        }
      >
        <p className="text-xs text-[var(--riven-text-secondary)]">
          Temporary Moments are never archived after deletion. Viewers currently watching will lose access right away.
        </p>
      </Dialog>

      {/* Report Moment Dialog */}
      <Dialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Report Moment"
        description={`Report this temporary update by @${activeStack.owner.username}.`}
        footer={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setReportOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={submittingReport}
              onClick={() => void handleReportMoment()}
            >
              Submit report
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="text-xs font-medium text-[var(--riven-text-primary)]">
            Reason
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="mt-1 w-full min-h-[40px] px-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value="Inappropriate temporary content">Inappropriate temporary content</option>
              <option value="Harassment or abusive behavior">Harassment or abusive behavior</option>
              <option value="Spam or misleading link">Spam or misleading link</option>
              <option value="Safety concern">Safety concern</option>
            </select>
          </label>
          <label className="text-xs font-medium text-[var(--riven-text-primary)]">
            Additional context (optional)
            <textarea
              value={reportExplanation}
              onChange={(e) => setReportExplanation(e.target.value.slice(0, 400))}
              rows={3}
              placeholder="Describe what happened..."
              className="mt-1 w-full p-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-sm text-[var(--riven-text-primary)]"
            />
          </label>
        </div>
      </Dialog>

      {/* Block User Dialog */}
      <Dialog
        open={blockConfirmOpen}
        onClose={() => setBlockConfirmOpen(false)}
        title={`Block @${activeStack.owner.username}?`}
        description="They will no longer see your Moments or profile, and you will no longer see theirs."
        footer={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setBlockConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={blocking}
              onClick={() => void handleBlockOwner()}
            >
              Block user
            </Button>
          </div>
        }
      >
        <p className="text-xs text-[var(--riven-text-secondary)]">
          You can unblock people anytime from You -&gt; Privacy &amp; Blocked Accounts.
        </p>
      </Dialog>
    </div>
  );
}
