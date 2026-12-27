import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LoadingState } from '../components/feedback/LoadingState';
import { NotFoundPage } from '../components/feedback/NotFoundPage';
import { AppShell } from './layouts/AppShell';
import {
  AccountStatusPage,
  AuthActionPage,
  ForgotPasswordPage,
  LoginPage,
  ProtectedRoute,
  PublicOnlyAuthRoute,
  SignupPage,
  VerifyEmailPage,
  WelcomePage,
} from '../features/auth';

const OnboardingPage = lazy(() =>
  import('../features/onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const HomeFoundationPage = lazy(() =>
  import('../features/home/HomeFoundationPage').then((m) => ({ default: m.HomeFoundationPage }))
);
const ChatsPage = lazy(() =>
  import('../features/messaging/ChatsPage').then((m) => ({ default: m.ChatsPage }))
);
const DiscoverPage = lazy(() =>
  import('../features/discovery/DiscoverPage').then((m) => ({ default: m.DiscoverPage }))
);
const InviteAcceptPage = lazy(() =>
  import('../features/discovery/InviteAcceptPage').then((m) => ({ default: m.InviteAcceptPage }))
);
const MemoryPage = lazy(() =>
  import('../features/memory/MemoryPage').then((m) => ({ default: m.MemoryPage }))
);
const CallsPage = lazy(() =>
  import('../features/calls/CallsPage').then((m) => ({ default: m.CallsPage }))
);
const YouPage = lazy(() =>
  import('../features/settings/YouPage').then((m) => ({ default: m.YouPage }))
);
const ProfilePage = lazy(() =>
  import('../features/profiles/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const MomentsPage = lazy(() =>
  import('../features/moments/MomentsPage').then((m) => ({ default: m.MomentsPage }))
);
const LiveRoomsPage = lazy(() =>
  import('../features/liveRooms/LiveRoomsPage').then((m) => ({ default: m.LiveRoomsPage }))
);
const LiveRoomDetailPage = lazy(() =>
  import('../features/liveRooms/LiveRoomDetailPage').then((m) => ({ default: m.LiveRoomDetailPage }))
);
const CommunityDiscoveryPage = lazy(() =>
  import('../features/communities/CommunityDiscoveryPage').then((m) => ({
    default: m.CommunityDiscoveryPage,
  }))
);
const CommunityDetailPage = lazy(() =>
  import('../features/communities/CommunityDetailPage').then((m) => ({
    default: m.CommunityDetailPage,
  }))
);
const PrivacyDashboardPage = lazy(() =>
  import('../features/privacy/PrivacyDashboardPage').then((m) => ({
    default: m.PrivacyDashboardPage,
  }))
);
const AdminModerationPage = lazy(() =>
  import('../features/moderation/AdminModerationPage').then((m) => ({
    default: m.AdminModerationPage,
  }))
);

function RouteLoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--riven-bg-canvas)]">
      <LoadingState label="Loading workspace..." />
    </div>
  );
}

function HomeIndexRoute() {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  if (isMobile) {
    return <Navigate to="/chats" replace />;
  }

  return <HomeFoundationPage />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Public Auth Routes */}
          <Route
            path="/welcome"
            element={
              <PublicOnlyAuthRoute>
                <WelcomePage />
              </PublicOnlyAuthRoute>
            }
          />
          <Route
            path="/auth/signup"
            element={
              <PublicOnlyAuthRoute>
                <SignupPage />
              </PublicOnlyAuthRoute>
            }
          />
          <Route
            path="/auth/login"
            element={
              <PublicOnlyAuthRoute>
                <LoginPage />
              </PublicOnlyAuthRoute>
            }
          />
          <Route
            path="/auth/forgot-password"
            element={
              <PublicOnlyAuthRoute>
                <ForgotPasswordPage />
              </PublicOnlyAuthRoute>
            }
          />
          <Route path="/auth/action" element={<AuthActionPage />} />
          <Route path="/auth/verify-email" element={<VerifyEmailPage />} />
          <Route path="/auth/status" element={<AccountStatusPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />

          {/* Protected Application Routes */}
          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route index element={<HomeIndexRoute />} />
              <Route path="chats" element={<ChatsPage />} />
              <Route path="discover" element={<DiscoverPage />} />
              <Route path="communities" element={<CommunityDiscoveryPage />} />
              <Route path="communities/:communityId" element={<CommunityDetailPage />} />
              <Route path="moments" element={<MomentsPage />} />
              <Route path="rooms" element={<LiveRoomsPage />} />
              <Route path="rooms/:roomId" element={<LiveRoomDetailPage />} />
              <Route path="calls" element={<CallsPage />} />
              <Route path="memory" element={<MemoryPage />} />
              <Route path="assistant" element={<MemoryPage defaultTab="assistant" />} />
              <Route path="privacy" element={<PrivacyDashboardPage />} />
              <Route path="admin/moderation" element={<AdminModerationPage />} />
              <Route path="you" element={<YouPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="profile/:identifier" element={<ProfilePage />} />
              <Route path="u/:identifier" element={<ProfilePage />} />
              <Route path="invite/:invitationId" element={<InviteAcceptPage />} />
              <Route path="*" element={<NotFoundPage signedIn />} />
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage signedIn={false} />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
