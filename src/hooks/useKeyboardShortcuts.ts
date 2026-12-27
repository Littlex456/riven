import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"]')) return true;
  return false;
}

export function useKeyboardShortcuts(handlers: {
  onOpenQuickJump: () => void;
  onOpenHelp: () => void;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      // Quick Jump: Cmd/Ctrl + K (intentionally allowed even from search inputs except native overrides)
      if (mod && !event.shiftKey && !event.altKey && key === 'k') {
        event.preventDefault();
        handlers.onOpenQuickJump();
        return;
      }

      // Keyboard shortcut help: Cmd/Ctrl + /
      if (mod && !event.shiftKey && !event.altKey && key === '/') {
        event.preventDefault();
        handlers.onOpenHelp();
        return;
      }

      // Never trigger single-key or Alt navigation shortcuts inside editable controls
      if (isEditableTarget(event.target)) return;

      // `?` opens shortcuts sheet
      if (!mod && !event.altKey && event.key === '?') {
        event.preventDefault();
        handlers.onOpenHelp();
        return;
      }

      // Alt + 1..6 for safe section switching (does not conflict with browser tabs/OS keys)
      if (event.altKey && !mod && !event.shiftKey) {
        switch (event.key) {
          case '1':
            event.preventDefault();
            navigate('/');
            break;
          case '2':
            event.preventDefault();
            navigate('/chats');
            break;
          case '3':
            event.preventDefault();
            navigate('/discover');
            break;
          case '4':
            event.preventDefault();
            navigate('/communities');
            break;
          case '5':
            event.preventDefault();
            navigate('/rooms');
            break;
          case '6':
            event.preventDefault();
            navigate('/memory');
            break;
          case '7':
            event.preventDefault();
            navigate('/you');
            break;
          default:
            break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers, navigate]);
}
