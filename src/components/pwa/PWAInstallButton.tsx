import { Download, Share, Smartphone, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export function PWAInstallButton({
  variant = 'sidebar',
}: {
  variant?: 'sidebar' | 'settings';
}) {
  const {
    canInstall,
    shouldShowBanner,
    isInstalled,
    isIOSSafari,
    showIOSGuide,
    setShowIOSGuide,
    promptInstall,
    dismissPrompt,
  } = usePWAInstall();

  const iosDialog = (
    <Dialog
      open={showIOSGuide}
      onClose={() => setShowIOSGuide(false)}
      title="Install RIVEN on iPhone or iPad"
      description="Add RIVEN to your Home Screen for a full-screen app experience."
      footer={
        <Button variant="primary" size="sm" onClick={() => setShowIOSGuide(false)}>
          Got it
        </Button>
      }
    >
      <ol className="flex flex-col gap-3 text-sm text-[var(--riven-text-secondary)]">
        <li className="flex items-start gap-2.5">
          <span className="size-5 rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">
            1
          </span>
          <span>
            Tap the <Share className="inline size-3.5 mx-0.5 text-[var(--riven-text-primary)]" aria-hidden="true" />{' '}
            <strong className="text-[var(--riven-text-primary)]">Share</strong> button in Safari.
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="size-5 rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">
            2
          </span>
          <span>
            Scroll down and tap <strong className="text-[var(--riven-text-primary)]">Add to Home Screen</strong>.
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="size-5 rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">
            3
          </span>
          <span>
            Tap <strong className="text-[var(--riven-text-primary)]">Add</strong> to launch RIVEN from your Home Screen.
          </span>
        </li>
      </ol>
    </Dialog>
  );

  if (variant === 'settings') {
    return (
      <>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--riven-text-primary)]">
              Install RIVEN app
            </p>
            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
              {isInstalled
                ? 'RIVEN is running in standalone app mode on this device.'
                : canInstall
                  ? isIOSSafari
                    ? 'Add RIVEN to your Home Screen via Safari Share menu.'
                    : 'Install RIVEN on your desktop or home screen for faster access and offline shell support.'
                  : 'Your browser does not currently expose a direct install prompt. You can use the browser menu to install if supported.'}
            </p>
          </div>
          {canInstall && !isInstalled && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={isIOSSafari ? <Smartphone className="size-3.5" /> : <Download className="size-3.5" />}
              onClick={() => void promptInstall()}
            >
              {isIOSSafari ? 'How to install' : 'Install'}
            </Button>
          )}
        </div>
        {iosDialog}
      </>
    );
  }

  if (!shouldShowBanner) return iosDialog;

  return (
    <>
      <div className="rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/70 p-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => void promptInstall()}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
        >
          <span className="size-7 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
            <Download className="size-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-[var(--riven-text-primary)] group-hover:text-[var(--riven-accent)] truncate">
              Install RIVEN
            </span>
            <span className="block text-[10px] text-[var(--riven-text-muted)] truncate">
              {isIOSSafari ? 'Add to Home Screen' : 'Desktop & offline shell'}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={dismissPrompt}
          aria-label="Dismiss install suggestion"
          className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer shrink-0"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {iosDialog}
    </>
  );
}
