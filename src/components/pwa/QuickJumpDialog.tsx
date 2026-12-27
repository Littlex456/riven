import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Brain,
  Compass,
  Home,
  MessageSquare,
  Radio,
  Search,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Dialog } from '../ui/Dialog';
import { cn } from '../../lib/utilities/cn';

interface JumpDestination {
  id: string;
  label: string;
  description: string;
  path: string;
  shortcut?: string;
  icon: typeof Home;
}

const DESTINATIONS: JumpDestination[] = [
  { id: 'chats', label: 'Chats', description: 'Direct and group conversations', path: '/chats', shortcut: 'Alt+2', icon: MessageSquare },
  { id: 'home', label: 'Home', description: 'Desktop overview and quick actions', path: '/', shortcut: 'Alt+1', icon: Home },
  { id: 'discover', label: 'Discover', description: 'Search people and invitations', path: '/discover', shortcut: 'Alt+3', icon: Compass },
  { id: 'communities', label: 'Communities', description: 'Browse and join topic communities', path: '/communities', shortcut: 'Alt+4', icon: Users },
  { id: 'rooms', label: 'Live Rooms', description: 'Real-time audio discussions', path: '/rooms', shortcut: 'Alt+5', icon: Radio },
  { id: 'memory', label: 'Memory', description: 'Conversation memory and facts', path: '/memory', shortcut: 'Alt+6', icon: Brain },
  { id: 'assistant', label: 'Assistant', description: 'RIVEN Intelligence workspace', path: '/assistant', icon: Sparkles },
  { id: 'you', label: 'Settings & You', description: 'Account, privacy, PWA & offline storage', path: '/you', shortcut: 'Alt+7', icon: User },
  { id: 'profile', label: 'Personal Profile', description: 'View your public profile page', path: '/profile', icon: User },
];

export function QuickJumpDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DESTINATIONS;
    return DESTINATIONS.filter(
      (d) => d.label.toLowerCase().includes(q) || d.description.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [filtered.length]);

  const go = (dest: JumpDestination) => {
    onClose();
    navigate(dest.path);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      go(filtered[activeIndex]);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Quick Jump"
      description="Navigate across RIVEN with your keyboard."
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="size-4 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search sections..."
            aria-label="Search RIVEN sections"
            className="w-full min-h-[42px] pl-9 pr-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-sm text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] focus:outline-none focus:border-[var(--riven-accent)]"
          />
        </div>

        <ul className="max-h-72 overflow-y-auto flex flex-col gap-1" role="listbox" aria-label="Destinations">
          {filtered.length === 0 ? (
            <li className="py-6 text-center text-xs text-[var(--riven-text-muted)]">
              No matching sections found.
            </li>
          ) : (
            filtered.map((dest, idx) => {
              const Icon = dest.icon;
              const selected = idx === activeIndex;
              return (
                <li key={dest.id} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => go(dest)}
                    className={cn(
                      'w-full px-3 py-2.5 rounded-[var(--riven-radius-md)] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer',
                      selected
                        ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                        : 'hover:bg-[var(--riven-bg-subtle)] text-[var(--riven-text-secondary)]'
                    )}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="size-4 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-[var(--riven-text-primary)] truncate">
                          {dest.label}
                        </span>
                        <span className="block text-xs text-[var(--riven-text-muted)] truncate">
                          {dest.description}
                        </span>
                      </span>
                    </span>
                    {dest.shortcut && (
                      <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-muted)] shrink-0">
                        {dest.shortcut}
                      </kbd>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </Dialog>
  );
}
