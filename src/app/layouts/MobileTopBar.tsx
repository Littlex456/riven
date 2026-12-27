import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bell,
  Check,
  Compass,
  Copy,
  LogOut,
  Radio,
  SlidersHorizontal,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { PRIMARY_NAVIGATION } from '../../constants/navigation';
import { ThemeToggle } from '../../components/shared/ThemeToggle';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { AccountSwitcherDialog } from '../../components/settings/AccountSwitcherDialog';
import { Avatar } from '../../components/ui/Avatar';
import { NotificationsDialog } from '../../features/notifications/NotificationsDialog';
import { useFirebase } from '../providers/FirebaseProvider';
import { logoutUser } from '../../services/authService';

export function MobileTopBar() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { profile, unreadNotificationsCount } = useFirebase();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const isMobileThreadOpen = pathname.startsWith('/chats') && Boolean(searchParams.get('c'));

  const current = PRIMARY_NAVIGATION.filter((item) => item.id !== 'home').find((item) =>
    pathname.startsWith(item.path)
  );
  const isProfileRoute = pathname.startsWith('/profile') || pathname.startsWith('/u/');
  const isRoomsRoute = pathname === '/rooms' || pathname.startsWith('/rooms/');
  const pageTitle = isRoomsRoute ? 'Live Rooms' : isProfileRoute ? 'Profile' : current?.label ?? 'Chats';

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  if (isMobileThreadOpen) {
    return null;
  }

  const handleCopyId = async () => {
    if (!profile?.publicId) return;
    try {
      await navigator.clipboard.writeText(profile.publicId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <>
      <header className="lg:hidden sticky top-0 z-30 pt-safe border-b border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl">
        <div className="mx-auto max-w-[480px] h-14 px-4 flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-[22px] leading-none font-bold tracking-tight text-[var(--riven-text-primary)] truncate">
              {pageTitle}
            </h1>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open notifications"
              className="relative min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] active:scale-95 transition-all cursor-pointer"
            >
              <Bell className="size-[19px]" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-[9px] font-mono font-bold inline-flex items-center justify-center ring-2 ring-[var(--riven-bg-surface)]">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open account menu"
              aria-expanded={menuOpen}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full ring-1 ring-[var(--riven-border)] hover:ring-[var(--riven-accent)] active:scale-95 transition-all cursor-pointer"
            >
              <Avatar
                name={profile?.displayName || profile?.username || 'R'}
                src={profile?.avatarUrl || undefined}
                size="sm"
              />
            </button>
          </div>
        </div>
      </header>

      <NotificationsDialog open={notifOpen} onClose={() => setNotifOpen(false)} />
      <AccountSwitcherDialog open={switcherOpen} onClose={() => setSwitcherOpen(false)} />

      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setMenuOpen(false)}
            className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile quick menu"
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[480px] mx-auto rounded-t-3xl border-t border-x border-[var(--riven-border)] bg-[var(--riven-bg-surface)] px-5 pt-2 pb-6 pb-safe shadow-[var(--riven-shadow-md)]"
            >
              <div className="w-10 h-1 rounded-full bg-[var(--riven-border-strong)] mx-auto mb-4" />

              <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--riven-border)]">
                {profile ? (
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      name={profile.displayName || profile.username}
                      src={profile.avatarUrl || undefined}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                        {profile.displayName}
                      </p>
                      <p className="text-xs font-mono text-[var(--riven-text-muted)] truncate">
                        @{profile.username} · {profile.publicId}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm font-semibold text-[var(--riven-text-primary)]">RIVEN Menu</p>
                )}

                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer shrink-0"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="py-4 border-b border-[var(--riven-border)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--riven-text-primary)]">Appearance</p>
                    <p className="text-xs text-[var(--riven-text-muted)]">Choose light or dark theme</p>
                  </div>
                  <ThemeToggle compact />
                </div>
                <PWAInstallButton variant="sidebar" />
              </div>

              <div className="pt-3 flex flex-col gap-1">
                {profile?.publicId && (
                  <button
                    type="button"
                    onClick={() => void handleCopyId()}
                    className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center justify-between gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-3">
                      {copiedId ? (
                        <Check className="size-4 text-[var(--riven-success)]" />
                      ) : (
                        <Copy className="size-4 text-[var(--riven-text-muted)]" />
                      )}
                      <span>{copiedId ? 'Copied Permanent ID' : 'Copy Permanent ID'}</span>
                    </span>
                    <span className="text-xs font-mono text-[var(--riven-text-muted)]">
                      {profile.publicId}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/profile');
                  }}
                  className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <UserIcon className="size-4 text-[var(--riven-text-muted)]" />
                  <span>View personal profile</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/you');
                  }}
                  className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <SlidersHorizontal className="size-4 text-[var(--riven-text-muted)]" />
                  <span>Account &amp; privacy settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/rooms');
                  }}
                  className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <Radio className="size-4 text-[var(--riven-text-muted)]" />
                  <span>Live Rooms</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/discover');
                  }}
                  className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <Compass className="size-4 text-[var(--riven-text-muted)]" />
                  <span>Discover people &amp; communities</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setSwitcherOpen(true);
                  }}
                  className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <ArrowLeftRight className="size-4 text-[var(--riven-text-muted)]" />
                  <span>Switch account</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void logoutUser();
                  }}
                  className="w-full min-h-[48px] px-3 mt-1 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] active:scale-[0.99] transition-all cursor-pointer text-left"
                >
                  <LogOut className="size-4" />
                  <span>Sign out</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
