import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string; label: string }>;
}> = [
  {
    title: 'Navigation',
    items: [
      { keys: 'Ctrl / ⌘ + K', label: 'Open Quick Jump switcher' },
      { keys: 'Alt + 1', label: 'Go to Home' },
      { keys: 'Alt + 2', label: 'Go to Chats' },
      { keys: 'Alt + 3', label: 'Go to Discover' },
      { keys: 'Alt + 4', label: 'Go to Communities' },
      { keys: 'Alt + 5', label: 'Go to Live Rooms' },
      { keys: 'Alt + 6', label: 'Go to Memory' },
      { keys: 'Alt + 7', label: 'Go to Settings & You' },
    ],
  },
  {
    title: 'Messaging & Dialogs',
    items: [
      { keys: 'Enter', label: 'Send message (desktop composer)' },
      { keys: 'Shift + Enter', label: 'Insert a new line in composer' },
      { keys: 'Esc', label: 'Close active menu, preview, or dialog' },
      { keys: '? or Ctrl / ⌘ + /', label: 'Show keyboard shortcuts' },
    ],
  },
];

export function KeyboardShortcutsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Keyboard Shortcuts"
      description="Single-key shortcuts pause automatically while typing in text fields."
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title}>
            <h3 className="text-xs font-semibold text-[var(--riven-text-primary)] mb-2">
              {group.title}
            </h3>
            <ul className="divide-y divide-[var(--riven-border)] border border-[var(--riven-border)] rounded-[var(--riven-radius-md)]">
              {group.items.map((item) => (
                <li
                  key={item.keys}
                  className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-[var(--riven-text-secondary)]">{item.label}</span>
                  <kbd className="font-mono text-[11px] px-2 py-0.5 rounded border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-primary)] shrink-0">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
