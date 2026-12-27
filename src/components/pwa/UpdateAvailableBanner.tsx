import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { useServiceWorkerUpdate } from '../../hooks/useServiceWorkerUpdate';

export function UpdateAvailableBanner({
  deferWarning,
}: {
  deferWarning?: string | null;
}) {
  const { updateAvailable, applying, applyUpdate, dismissUpdate } = useServiceWorkerUpdate();

  return (
    <AnimatePresence>
      {updateAvailable && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.18 }}
          className="fixed bottom-20 lg:bottom-5 right-4 left-4 sm:left-auto z-50 sm:w-[360px] rounded-[var(--riven-radius-lg)] border border-[var(--riven-border-strong)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] p-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--riven-text-primary)]">
                New version of RIVEN ready
              </p>
              <p className="mt-0.5 text-xs text-[var(--riven-text-muted)]">
                {deferWarning
                  ? deferWarning
                  : 'Reload when ready to apply the latest improvements.'}
              </p>
            </div>
            <button
              type="button"
              onClick={dismissUpdate}
              aria-label="Dismiss update notification"
              className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer shrink-0"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={dismissUpdate}>
              Later
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={applying}
              leftIcon={<RefreshCw className="size-3.5" />}
              onClick={applyUpdate}
            >
              {deferWarning ? 'Reload anyway' : 'Update now'}
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
