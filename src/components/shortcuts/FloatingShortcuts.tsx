import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Brain, Sparkles, X } from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import {
  normalizeShortcutPreferences,
  readLocalShortcutPreferences,
  SHORTCUT_PREFS_UPDATED_EVENT,
} from '../../constants/shortcuts';
import { cn } from '../../lib/utilities/cn';
import type { FloatingShortcutPreferences } from '../../types/domain';

export function FloatingShortcuts({
  hidden,
}: {
  hidden?: boolean;
  onOpenSearch?: () => void;
}) {
  const { settings } = useFirebase();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const prefersReduced = useReducedMotion();

  const [prefs, setPrefs] = useState<FloatingShortcutPreferences>(() =>
    settings?.shortcut_preferences
      ? normalizeShortcutPreferences(settings.shortcut_preferences)
      : readLocalShortcutPreferences()
  );
  const [open, setOpen] = useState(false);
  const [tucked, setTucked] = useState(false);
  const tuckTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => {
      if (open) return;
      setTucked(true);
      if (tuckTimerRef.current !== null) window.clearTimeout(tuckTimerRef.current);
      tuckTimerRef.current = window.setTimeout(() => setTucked(false), 650);
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      if (tuckTimerRef.current !== null) window.clearTimeout(tuckTimerRef.current);
    };
  }, [open]);

  useEffect(() => {
    if (settings?.shortcut_preferences) {
      setPrefs(normalizeShortcutPreferences(settings.shortcut_preferences));
    }
  }, [settings?.shortcut_preferences]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<FloatingShortcutPreferences>).detail;
      setPrefs(detail ? normalizeShortcutPreferences(detail) : readLocalShortcutPreferences());
    };
    window.addEventListener(SHORTCUT_PREFS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(SHORTCUT_PREFS_UPDATED_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const goTo = useCallback(
    (path: string) => {
      setOpen(false);
      navigate(path);
    },
    [navigate]
  );

  // Hide inside open mobile chat thread, active calls, dialogs, or when already on Assistant/Memory
  const isMobileThreadOpen = pathname.startsWith('/chats') && Boolean(searchParams.get('c'));
  const isOnMemoryOrAssistant =
    pathname === '/memory' ||
    pathname.startsWith('/memory/') ||
    pathname === '/assistant' ||
    pathname.startsWith('/assistant/');

  if (hidden || !prefs.enabled || isMobileThreadOpen || isOnMemoryOrAssistant) {
    return null;
  }

  const isLeft = prefs.position === 'bottom-left' || prefs.position === 'mid-left';
  const isMid = prefs.position === 'mid-right' || prefs.position === 'mid-left';

  const positionClass = cn(
    'fixed z-40 flex flex-col gap-2 transition-all duration-200',
    isLeft ? 'left-3.5 lg:left-[268px] items-start' : 'right-3.5 lg:right-6 items-end',
    isMid
      ? 'top-1/2 -translate-y-1/2'
      : pathname.startsWith('/chats')
        ? 'bottom-[94px] lg:bottom-24'
        : 'bottom-[90px] lg:bottom-6',
    tucked && !open && 'opacity-40 scale-90 lg:opacity-100 lg:scale-100'
  );

  return (
    <div ref={containerRef} className={positionClass} aria-label="Personal Assistant and Memory">
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label="Assistant and Memory"
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: isMid ? 0 : 8, scale: 0.96 }}
            animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: isMid ? 0 : 6, scale: 0.96 }}
            transition={{ duration: prefersReduced ? 0.08 : 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-1 p-1.5 min-w-[224px] rounded-[var(--riven-radius-lg)] bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => goTo('/memory?tab=assistant')}
              className="w-full min-h-[46px] px-3 py-2 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-left hover:bg-[var(--riven-bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] cursor-pointer transition-colors"
            >
              <span className="size-8 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
                <Sparkles className="size-4" />
              </span>
              <span className="flex flex-col min-w-0">
                <span className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                  Personal Assistant
                </span>
                <span className="text-[11px] text-[var(--riven-text-muted)] truncate">
                  Ask, draft, and summarize
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => goTo('/memory?tab=vault')}
              className="w-full min-h-[46px] px-3 py-2 rounded-[var(--riven-radius-md)] flex items-center gap-2.5 text-left hover:bg-[var(--riven-bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] cursor-pointer transition-colors"
            >
              <span className="size-8 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
                <Brain className="size-4" />
              </span>
              <span className="flex flex-col min-w-0">
                <span className="text-sm font-medium text-[var(--riven-text-primary)] truncate">
                  Memory Vault
                </span>
                <span className="text-[11px] text-[var(--riven-text-muted)] truncate">
                  Saved context and citations
                </span>
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={open ? 'Close Assistant and Memory menu' : 'Open Personal Assistant and Memory'}
        title="Assistant & Memory"
        className={cn(
          'size-11 sm:size-12 rounded-full shadow-[var(--riven-shadow-md)] border inline-flex items-center justify-center cursor-pointer transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--riven-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--riven-bg-canvas)]',
          open
            ? 'bg-[var(--riven-bg-surface)] border-[var(--riven-border)] text-[var(--riven-text-primary)]'
            : 'bg-[var(--riven-accent)] border-white/15 text-[var(--riven-accent-ink)]'
        )}
      >
        {open ? <X className="size-4.5 sm:size-5" /> : <Sparkles className="size-4.5 sm:size-5" />}
      </button>
    </div>
  );
}
