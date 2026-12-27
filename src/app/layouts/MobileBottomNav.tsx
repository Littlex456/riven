import { useRef } from 'react';
import { NavLink, useLocation, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { Phone, type LucideIcon } from 'lucide-react';
import { useFirebase } from '../providers/FirebaseProvider';
import { useGestures } from '../providers/GestureProvider';
import { GESTURE_SCROLL_TOP_EVENT } from '../../constants/gestures';
import { PRIMARY_NAVIGATION } from '../../constants/navigation';
import { NAV_ICON_MAP } from '../../components/navigation/NavIcons';
import { cn } from '../../lib/utilities/cn';

interface MobileNavEntry {
  id: string;
  label: string;
  path: string;
  Icon: LucideIcon;
}

const MOBILE_NAVIGATION: MobileNavEntry[] = PRIMARY_NAVIGATION.filter(
  (item) => item.id !== 'home'
).map((item) =>
  item.id === 'memory'
    ? { id: 'calls', label: 'Calls', path: '/calls', Icon: Phone }
    : { id: item.id, label: item.label, path: item.path, Icon: NAV_ICON_MAP[item.id] }
);

export function MobileBottomNav() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const { notifications } = useFirebase();
  const { prefs, thresholds, shouldAnimate, haptic } = useGestures();
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);

  if (pathname.startsWith('/chats') && Boolean(searchParams.get('c'))) {
    return null;
  }

  const hasUnreadChats = notifications.some(
    (n) =>
      !n.read &&
      (n.type === 'message' ||
        n.type === 'message_request' ||
        n.type === 'group_mention' ||
        n.type === 'group_invite')
  );

  const handleNavClick = (itemId: string, isActive: boolean) => {
    if (!isActive || !prefs.enabled || !prefs.doubleTapNavTopEnabled) {
      lastTapRef.current = null;
      return;
    }
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.id === itemId && now - lastTapRef.current.at <= thresholds.doubleTapMs) {
      lastTapRef.current = null;
      haptic('light');
      window.dispatchEvent(new CustomEvent(GESTURE_SCROLL_TOP_EVENT));
      window.scrollTo({ top: 0, behavior: shouldAnimate ? 'smooth' : 'auto' });
    } else {
      lastTapRef.current = { id: itemId, at: now };
    }
  };

  return (
    <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 pointer-events-none px-3 pb-safe">
      <nav
        aria-label="Mobile navigation"
        className="pointer-events-auto mx-auto max-w-[440px] mb-2.5 rounded-[24px] border border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl shadow-[var(--riven-shadow-md)] p-1.5"
      >
        <div className="grid grid-cols-4 gap-0.5 items-center">
          {MOBILE_NAVIGATION.map((item) => {
            const Icon = item.Icon;
            const isActive = pathname === item.path || pathname.startsWith(`${item.path}/`);
            const showDot = item.id === 'chats' && hasUnreadChats && !isActive;
            return (
              <NavLink
                key={item.id}
                to={item.path}
                onClick={() => handleNavClick(item.id, isActive)}
                className={cn(
                  'relative flex flex-col items-center justify-center h-[52px] rounded-[18px] gap-0.5 px-1',
                  'text-[10px] font-medium whitespace-nowrap transition-colors duration-150 active:scale-[0.96]',
                  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--riven-accent)]',
                  isActive
                    ? 'text-[var(--riven-accent)] font-semibold'
                    : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-bottom-nav-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    className="absolute inset-0 rounded-[18px] bg-[var(--riven-accent-soft)]"
                  />
                )}
                <motion.span
                  animate={{ scale: isActive ? 1.06 : 1 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="relative z-10 inline-flex items-center justify-center"
                >
                  <Icon
                    className="size-[19px] shrink-0"
                    strokeWidth={isActive ? 2.3 : 1.85}
                    aria-hidden="true"
                  />
                  {showDot && (
                    <span
                      className="absolute -top-0.5 -right-1 size-2 rounded-full bg-[var(--riven-accent)] ring-2 ring-[var(--riven-bg-surface)]"
                      aria-hidden="true"
                    />
                  )}
                </motion.span>
                <span className="relative z-10">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
