import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bell,
  ChevronsUpDown,
  Keyboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Shield,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { PRIMARY_NAVIGATION } from '../../constants/navigation';
import { NAV_ICON_MAP } from '../../components/navigation/NavIcons';
import { BrandWordmark } from '../../components/shared/BrandWordmark';
import { ThemeToggle } from '../../components/shared/ThemeToggle';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { AccountSwitcherDialog } from '../../components/settings/AccountSwitcherDialog';
import { Avatar } from '../../components/ui/Avatar';
import { NotificationsDialog } from '../../features/notifications/NotificationsDialog';
import { useFirebase } from '../providers/FirebaseProvider';
import { cn } from '../../lib/utilities/cn';
import { logoutUser } from '../../services/authService';

const SIDEBAR_COLLAPSE_KEY = 'riven.desktop.sidebar_collapsed';

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

const EXPLORE_NAV = [
  { id: 'communities', label: 'Communities', path: '/communities', Icon: Users },
  { id: 'rooms', label: 'Live Rooms', path: '/rooms', Icon: Radio },
  { id: 'privacy', label: 'Privacy & Data', path: '/privacy', Icon: Shield },
] as const;

export function DesktopSidebar({
  onOpenQuickJump,
  onOpenShortcuts,
}: {
  onOpenQuickJump?: () => void;
  onOpenShortcuts?: () => void;
}) {
  const { profile, notifications, unreadNotificationsCount, pendingOutboxCount } = useFirebase();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl K';
  const hasUnreadChats = notifications.some(
    (n) =>
      !n.read &&
      (n.type === 'message' ||
        n.type === 'message_request' ||
        n.type === 'group_mention' ||
        n.type === 'group_invite')
  );

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // Ignore storage error
    }
  }, [collapsed]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  const renderNavItem = (
    key: string,
    label: string,
    path: string,
    Icon: typeof Users,
    options?: { end?: boolean; showOutboxBadge?: boolean; showUnreadDot?: boolean }
  ) => {
    const isActive = options?.end
      ? pathname === path
      : pathname === path || pathname.startsWith(`${path}/`);

    return (
      <NavLink
        key={key}
        to={path}
        end={options?.end}
        title={collapsed ? label : undefined}
        aria-label={collapsed ? label : undefined}
        className={cn(
          'relative flex items-center min-h-[40px] rounded-[var(--riven-radius-md)]',
          'text-sm font-medium whitespace-nowrap transition-colors duration-150 active:scale-[0.985]',
          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--riven-accent)]',
          collapsed ? 'justify-center px-0' : 'gap-3 px-3 py-2',
          isActive
            ? 'text-[var(--riven-accent)] font-semibold'
            : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]/80 hover:text-[var(--riven-text-primary)]'
        )}
      >
        {isActive && (
          <motion.span
            layoutId="desktop-nav-active-bg"
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
            className="absolute inset-0 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] -z-10"
          />
        )}
        <span className="relative inline-flex items-center justify-center shrink-0">
          <Icon className="size-[18px]" strokeWidth={isActive ? 2.2 : 1.85} aria-hidden="true" />
          {options?.showUnreadDot && !isActive && (
            <span
              className="absolute -top-0.5 -right-1 size-2 rounded-full bg-[var(--riven-accent)] ring-2 ring-[var(--riven-bg-surface)]"
              aria-hidden="true"
            />
          )}
        </span>
        {!collapsed && <span className="flex-1 truncate">{label}</span>}
        {options?.showOutboxBadge && (
          <span
            title={`${pendingOutboxCount} message(s) queued`}
            className={cn(
              'min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--riven-warning-soft)] border border-[var(--riven-warning)]/40 text-[var(--riven-warning)] text-[10px] font-mono font-semibold inline-flex items-center justify-center',
              collapsed && 'absolute top-1 right-1 min-w-[14px] h-[14px] text-[9px]'
            )}
          >
            {pendingOutboxCount > 9 ? '9+' : pendingOutboxCount}
          </span>
        )}
      </NavLink>
    );
  };

  return (
    <>
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden lg:flex lg:flex-col lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-[var(--riven-border-hairline)] bg-[var(--riven-bg-surface)] transition-[width] duration-200 relative z-20',
          collapsed ? 'lg:w-[74px]' : 'lg:w-[258px]'
        )}
      >
        <div
          className={cn(
            'flex items-center h-16 border-b border-[var(--riven-border-hairline)] shrink-0',
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          )}
        >
          {!collapsed ? (
            <BrandWordmark />
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="size-10 rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <PanelLeftOpen className="size-4.5" />
            </button>
          )}
          {!collapsed && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label="Open notifications"
                title="Notifications"
                className="relative size-9 rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <Bell className="size-[18px]" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-[9px] font-mono font-bold inline-flex items-center justify-center ring-2 ring-[var(--riven-bg-surface)]">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="size-9 rounded-full text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <PanelLeftClose className="size-4" />
              </button>
            </div>
          )}
        </div>

        {collapsed && (
          <div className="px-2 pt-3 flex justify-center">
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open notifications"
              title="Notifications"
              className="relative size-10 rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <Bell className="size-[18px]" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[var(--riven-accent)] ring-2 ring-[var(--riven-bg-surface)]" />
              )}
            </button>
          </div>
        )}

        {onOpenQuickJump && (
          <div className={cn('pt-3', collapsed ? 'px-2' : 'px-3')}>
            <button
              type="button"
              onClick={onOpenQuickJump}
              aria-label="Quick jump search"
              title={`Quick jump (${shortcutLabel})`}
              className={cn(
                'w-full min-h-[38px] rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)]/80 hover:bg-[var(--riven-bg-hover)] text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] transition-colors flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--riven-accent)]',
                collapsed ? 'justify-center px-0' : 'justify-between px-3'
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="size-3.5 shrink-0" aria-hidden="true" />
                {!collapsed && <span className="text-xs truncate">Search...</span>}
              </span>
              {!collapsed && (
                <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--riven-bg-surface)] text-[var(--riven-text-muted)] shadow-xs shrink-0">
                  {shortcutLabel}
                </kbd>
              )}
            </button>
          </div>
        )}

        <nav className={cn('flex-1 py-4 flex flex-col gap-5 overflow-y-auto overscroll-contain-y', collapsed ? 'px-2' : 'px-3')}>
          <div className="flex flex-col gap-0.5">
            {!collapsed && (
              <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                Workspace
              </p>
            )}
            {PRIMARY_NAVIGATION.map((item) =>
              renderNavItem(item.id, item.label, item.path, NAV_ICON_MAP[item.id], {
                end: item.path === '/',
                showOutboxBadge: item.id === 'chats' && pendingOutboxCount > 0,
                showUnreadDot: item.id === 'chats' && hasUnreadChats,
              })
            )}
          </div>

          <div className="flex flex-col gap-0.5">
            {!collapsed ? (
              <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
                Explore &amp; privacy
              </p>
            ) : (
              <div className="mx-2 my-1 h-px bg-[var(--riven-border-hairline)]" />
            )}
            {EXPLORE_NAV.map((item) =>
              renderNavItem(item.id, item.label, item.path, item.Icon)
            )}
          </div>
        </nav>

        <div className={cn('border-t border-[var(--riven-border-hairline)] flex flex-col gap-2.5', collapsed ? 'p-2 items-center' : 'p-3')}>
          {!collapsed && <PWAInstallButton variant="sidebar" />}

          {profile && (
            <div ref={accountMenuRef} className="relative w-full">
              <AnimatePresence>
                {accountMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    role="menu"
                    className={cn(
                      'absolute bottom-full mb-2 z-50 w-56 p-1.5 rounded-[var(--riven-radius-lg)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] flex flex-col gap-1',
                      collapsed ? 'left-0' : 'inset-x-0 w-full'
                    )}
                  >
                    <div className="px-2.5 py-2 flex items-center justify-between gap-2 border-b border-[var(--riven-border-hairline)] mb-0.5">
                      <span className="text-xs font-medium text-[var(--riven-text-secondary)]">Theme</span>
                      <ThemeToggle compact />
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        navigate('/profile');
                      }}
                      className="w-full min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <UserIcon className="size-3.5 text-[var(--riven-text-muted)]" />
                      <span>View profile</span>
                    </button>
                    {onOpenShortcuts && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onOpenShortcuts();
                        }}
                        className="w-full min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center justify-between gap-2 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Keyboard className="size-3.5 text-[var(--riven-text-muted)]" />
                          <span>Keyboard shortcuts</span>
                        </span>
                        <kbd className="text-[10px] font-mono text-[var(--riven-text-muted)]">?</kbd>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setSwitcherOpen(true);
                      }}
                      className="w-full min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer text-left"
                    >
                      <ArrowLeftRight className="size-3.5 text-[var(--riven-text-muted)]" />
                      <span>Switch account</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        void logoutUser();
                      }}
                      className="w-full min-h-[36px] px-2.5 mt-0.5 rounded-[var(--riven-radius-sm)] flex items-center gap-2.5 text-xs font-medium text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] cursor-pointer text-left"
                    >
                      <LogOut className="size-3.5" />
                      <span>Sign out</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
                className={cn(
                  'w-full rounded-[var(--riven-radius-md)] p-2 flex items-center gap-2.5 hover:bg-[var(--riven-bg-subtle)] active:scale-[0.985] transition-all cursor-pointer text-left',
                  collapsed && 'justify-center p-1.5'
                )}
              >
                <Avatar
                  name={profile.displayName || profile.username}
                  src={profile.avatarUrl || undefined}
                  size="sm"
                />
                {!collapsed && (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                        {profile.displayName}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate">
                        @{profile.username}
                      </p>
                    </div>
                    <ChevronsUpDown className="size-3.5 text-[var(--riven-text-muted)] shrink-0" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </aside>

      <NotificationsDialog open={notifOpen} onClose={() => setNotifOpen(false)} />
      <AccountSwitcherDialog open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
    </>
  );
}
