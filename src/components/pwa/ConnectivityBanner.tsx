import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, ChevronDown, ChevronUp, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

const ONLINE_ONLY_FEATURES = [
  'Live voice and video calls',
  'Live Rooms real-time audio spaces',
  'Cloud AI assistant and semantic memory search',
  'Server-side people and community discovery search',
  'Sending attachments, media uploads, and real-time presence',
];

export function ConnectivityBanner({
  pendingOutboxCount = 0,
}: {
  pendingOutboxCount?: number;
}) {
  const { isOnline, justReconnected } = useOnlineStatus();
  const [expanded, setExpanded] = useState(false);

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-banner"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16 }}
          className="border-b border-[var(--riven-warning)]/40 bg-[var(--riven-warning-soft)] px-4 py-2 text-xs text-[var(--riven-text-primary)]"
        >
          <div className="mx-auto max-w-[1440px] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="size-3.5 text-[var(--riven-warning)] shrink-0" aria-hidden="true" />
              <span className="font-medium">
                You are offline. Drafts and queued text messages stay saved on this device
                {pendingOutboxCount > 0 ? ` (${pendingOutboxCount} queued)` : ''}.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--riven-warning)] hover:underline cursor-pointer shrink-0"
            >
              <span>{expanded ? 'Hide details' : 'What needs internet?'}</span>
              {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
          </div>
          {expanded && (
            <div className="mx-auto max-w-[1440px] pt-2 mt-2 border-t border-[var(--riven-warning)]/25">
              <p className="text-[11px] text-[var(--riven-text-secondary)] mb-1">
                The following features require an active internet connection:
              </p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 text-[11px] text-[var(--riven-text-muted)] list-disc list-inside">
                {ONLINE_ONLY_FEATURES.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </motion.div>
      )}

      {isOnline && justReconnected && (
        <motion.div
          key="online-banner"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16 }}
          className="border-b border-[var(--riven-success)]/40 bg-[var(--riven-success-soft)] px-4 py-1.5 text-xs text-[var(--riven-text-primary)]"
        >
          <div className="mx-auto max-w-[1440px] flex items-center gap-2">
            <CheckCircle2 className="size-3.5 text-[var(--riven-success)] shrink-0" aria-hidden="true" />
            <span>
              Back online.
              {pendingOutboxCount > 0
                ? ` Syncing ${pendingOutboxCount} queued message${pendingOutboxCount === 1 ? '' : 's'}...`
                : ' Connection restored.'}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
