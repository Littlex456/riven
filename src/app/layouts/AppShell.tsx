import { useCallback, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { DesktopSidebar } from './DesktopSidebar';
import { MobileTopBar } from './MobileTopBar';
import { MobileBottomNav } from './MobileBottomNav';
import { ConnectivityBanner } from '../../components/pwa/ConnectivityBanner';
import { UpdateAvailableBanner } from '../../components/pwa/UpdateAvailableBanner';
import { QuickJumpDialog } from '../../components/pwa/QuickJumpDialog';
import { KeyboardShortcutsDialog } from '../../components/pwa/KeyboardShortcutsDialog';
import { QuickActionsSheet } from '../../components/gestures/QuickActionsSheet';
import { ReminderSchedulerHost } from '../../components/messaging/ReminderSchedulerHost';
import { FloatingShortcuts } from '../../components/shortcuts/FloatingShortcuts';
import { GESTURE_NEW_CHAT_EVENT, GESTURE_NEW_MOMENT_EVENT } from '../../constants/gestures';
import { useDeviceShake } from '../../hooks/gestures/useDeviceShake';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { recognizeTouchStroke, type StrokePoint } from '../../lib/gestures/strokeRecognizer';
import { useFirebase } from '../providers/FirebaseProvider';
import { useGestures } from '../providers/GestureProvider';
import { cn } from '../../lib/utilities/cn';
import {
  ActiveCallOverlay,
  CallProvider,
  IncomingCallModal,
  PreCallPreviewDialog,
  useCalls,
} from '../../features/calls';
import { LiveRoomMiniPlayer, LiveRoomProvider, useLiveRoom } from '../../features/liveRooms';

const MAIN_SWIPE_TABS = ['/chats', '/discover', '/communities', '/moments'];

function isInsideHorizontalScrollerOrControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, button, a, [role="dialog"], [contenteditable="true"], .overflow-x-auto, .overflow-x-scroll, svg')) {
    return true;
  }
  return false;
}

function AppShellInner() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { pendingOutboxCount } = useFirebase();
  const { prefs, thresholds, motionPermissionState, setQuickActionsOpen, haptic } = useGestures();
  const { activeCall } = useCalls();
  const { activeRoom } = useLiveRoom();
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const tabSwipeRef = useRef<{ x: number; y: number; points: StrokePoint[]; isEmptyCanvas: boolean } | null>(null);

  const isMobileThreadOpen = pathname.startsWith('/chats') && Boolean(searchParams.get('c'));
  const isChatsRoute = pathname === '/chats' || pathname.startsWith('/chats/');

  const openQuickJump = useCallback(() => setQuickJumpOpen(true), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);

  const shortcutHandlers = useMemo(
    () => ({ onOpenQuickJump: openQuickJump, onOpenHelp: openShortcuts }),
    [openQuickJump, openShortcuts]
  );
  useKeyboardShortcuts(shortcutHandlers);

  const openMomentComposer = useCallback(() => {
    haptic('success');
    navigate('/moments?compose=1');
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(GESTURE_NEW_MOMENT_EVENT)), 60);
  }, [haptic, navigate]);

  const handleShakeAction = useCallback(() => {
    haptic('medium');
    if (prefs.shakeAction === 'new_chat') {
      navigate('/chats');
      window.setTimeout(() => window.dispatchEvent(new CustomEvent(GESTURE_NEW_CHAT_EVENT)), 60);
    } else if (prefs.shakeAction === 'new_moment') {
      openMomentComposer();
    } else if (prefs.shakeAction === 'assistant') {
      navigate('/memory?tab=assistant');
    } else {
      setQuickActionsOpen(true);
    }
  }, [haptic, navigate, openMomentComposer, prefs.shakeAction, setQuickActionsOpen]);

  useDeviceShake({
    enabled: prefs.enabled && prefs.shakeEnabled && motionPermissionState === 'granted',
    thresholdDelta: thresholds.shakeDelta,
    onShake: handleShakeAction,
  });

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!prefs.enabled || isMobileThreadOpen || e.touches.length !== 1) return;
    if (activeCall || document.querySelector('[role="dialog"]')) return;
    const t = e.touches[0];
    // Preserve OS native back-swipe edge gesture
    if (t.clientX < thresholds.edgeGuardPx || t.clientX > window.innerWidth - thresholds.edgeGuardPx) {
      return;
    }
    if (isInsideHorizontalScrollerOrControl(e.target)) return;
    const isEmptyCanvas = e.target === e.currentTarget || (e.target instanceof Element && e.target.getAttribute('data-gesture-canvas') === 'true');
    tabSwipeRef.current = {
      x: t.clientX,
      y: t.clientY,
      points: isEmptyCanvas ? [{ x: t.clientX, y: t.clientY }] : [],
      isEmptyCanvas,
    };
  };

  const handleMainTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const st = tabSwipeRef.current;
    if (!st || !st.isEmptyCanvas || !prefs.quickCaptureEnabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    const last = st.points[st.points.length - 1];
    if (!last || Math.hypot(t.clientX - last.x, t.clientY - last.y) >= 4) {
      st.points.push({ x: t.clientX, y: t.clientY });
    }
  };

  const handleMainTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const st = tabSwipeRef.current;
    tabSwipeRef.current = null;
    if (!st) return;

    // Optional Quick Capture: circle stroke on designated empty canvas background (never auto-publishes)
    if (st.isEmptyCanvas && prefs.quickCaptureEnabled && st.points.length >= 10) {
      const stroke = recognizeTouchStroke(st.points);
      if (stroke === 'circle') {
        openMomentComposer();
        return;
      }
    }

    if (!prefs.navSwipeEnabled || isChatsRoute) return;
    const currentIdx = MAIN_SWIPE_TABS.findIndex(
      (tabPath) => pathname === tabPath || pathname.startsWith(`${tabPath}/`)
    );
    if (currentIdx === -1) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - st.x;
    const dy = touch.clientY - st.y;
    // Strict horizontal axis lock so vertical scrolling never switches tabs
    if (Math.abs(dx) < thresholds.navSwipePx || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
    if (nextIdx >= 0 && nextIdx < MAIN_SWIPE_TABS.length) {
      haptic('light');
      navigate(MAIN_SWIPE_TABS[nextIdx]);
    }
  };

  const updateDeferWarning = activeCall
    ? 'A call is currently active. Updating now will reload the page and disconnect the call.'
    : activeRoom
      ? 'You are currently in a Live Room. Updating now will leave the room and reload the app.'
      : null;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row overflow-x-clip bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]">
      <DesktopSidebar
        onOpenQuickJump={openQuickJump}
        onOpenShortcuts={openShortcuts}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <ConnectivityBanner pendingOutboxCount={pendingOutboxCount} />
        <MobileTopBar />
        <main
          data-gesture-canvas="true"
          onTouchStart={handleMainTouchStart}
          onTouchMove={handleMainTouchMove}
          onTouchEnd={handleMainTouchEnd}
          onTouchCancel={() => {
            tabSwipeRef.current = null;
          }}
          className={cn(
            'flex-1 min-w-0',
            isChatsRoute ? 'lg:pb-4' : 'lg:pb-8',
            isMobileThreadOpen || isChatsRoute ? 'pb-0' : 'pb-24'
          )}
        >
          {isMobileThreadOpen ? (
            <div className="mx-auto w-full max-w-[480px] lg:max-w-[1440px] lg:px-5 lg:py-4 px-0 py-0">
              <Outlet />
            </div>
          ) : (
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                'mx-auto w-full',
                isChatsRoute
                  ? 'max-w-[480px] lg:max-w-[1440px] lg:px-5 lg:py-4'
                  : 'max-w-[480px] lg:max-w-6xl xl:max-w-[1280px] lg:px-8 lg:py-8',
                isChatsRoute ? 'px-0 py-0' : 'px-4 sm:px-6 py-4'
              )}
            >
              <Outlet />
            </motion.div>
          )}
        </main>
        <MobileBottomNav />
      </div>

      <PreCallPreviewDialog />
      <IncomingCallModal />
      <ActiveCallOverlay />
      <LiveRoomMiniPlayer />
      <ReminderSchedulerHost />
      <QuickActionsSheet />
      <FloatingShortcuts
        hidden={Boolean(activeCall || quickJumpOpen || shortcutsOpen)}
        onOpenSearch={openQuickJump}
      />
      <UpdateAvailableBanner deferWarning={updateDeferWarning} />
      <QuickJumpDialog open={quickJumpOpen} onClose={() => setQuickJumpOpen(false)} />
      <KeyboardShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

export function AppShell() {
  return (
    <CallProvider>
      <LiveRoomProvider>
        <AppShellInner />
      </LiveRoomProvider>
    </CallProvider>
  );
}
