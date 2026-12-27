import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { X } from 'lucide-react';
import { Button } from './Button';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'md' | 'lg' | 'xl';
  children: ReactNode;
  footer?: ReactNode;
}

const DIALOG_SIZE_CLASSES = {
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-3xl',
} as const;

export function Dialog({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
}: DialogProps) {
  const dragControls = useDragControls();
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="riven-dialog-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 32, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 520) {
                onClose();
              }
            }}
            className={`w-full max-w-[480px] ${DIALOG_SIZE_CLASSES[size]} max-h-[92dvh] flex flex-col mx-auto rounded-t-[28px] sm:rounded-[var(--riven-radius-xl)] border border-[var(--riven-border-hairline)] sm:border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] overflow-hidden pb-safe sm:pb-0`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="sm:hidden w-full pt-2.5 pb-1.5 flex justify-center cursor-grab active:cursor-grabbing touch-none shrink-0"
              aria-hidden="true"
            >
              <div className="w-10 h-1.5 rounded-full bg-[var(--riven-border-strong)]/80" />
            </div>
            <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-3 sm:py-4 border-b border-[var(--riven-border-hairline)] shrink-0">
              <div className="min-w-0">
                <h2
                  id="riven-dialog-title"
                  className="text-base font-semibold tracking-tight text-[var(--riven-text-primary)]"
                >
                  {title}
                </h2>
                {description && (
                  <p className="mt-1 text-xs text-[var(--riven-text-muted)] leading-relaxed">
                    {description}
                  </p>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label="Close dialog"
                className="min-w-[40px] min-h-[40px] px-2 -mr-1 rounded-full"
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="px-5 sm:px-6 py-4 sm:py-5 text-sm text-[var(--riven-text-secondary)] flex-1 min-h-0 overflow-y-auto overscroll-contain-y">
              {children}
            </div>
            {footer && (
              <div className="flex items-center justify-end gap-2 px-5 sm:px-6 py-3.5 sm:py-4 border-t border-[var(--riven-border-hairline)] bg-[var(--riven-bg-subtle)]/70 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
