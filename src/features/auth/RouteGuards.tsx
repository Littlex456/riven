import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { ErrorState } from '../../components/feedback/ErrorState';
import { LoadingState } from '../../components/feedback/LoadingState';

function getSafeReturnPath(state: unknown): string {
  if (
    typeof state === 'object' &&
    state !== null &&
    'from' in state &&
    typeof (state as { from: unknown }).from === 'string'
  ) {
    const candidate = (state as { from: string }).from;
    if (candidate.startsWith('/') && !candidate.startsWith('//')) {
      return candidate;
    }
  }
  return '/';
}

export function ProtectedRoute() {
  const { accountGate, accountError, refreshAccount } = useFirebase();
  const location = useLocation();

  if (accountGate === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--riven-bg-canvas)]">
        <LoadingState label="Restoring your RIVEN session..." />
      </div>
    );
  }

  if (accountError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--riven-bg-canvas)]">
        <div className="w-full max-w-md">
          <ErrorState
            title="Unable to verify account session"
            message={accountError}
            onRetry={() => void refreshAccount()}
          />
        </div>
      </div>
    );
  }

  if (accountGate === 'signed_out') {
    return <Navigate to="/welcome" state={{ from: location.pathname + location.search }} replace />;
  }

  if (accountGate === 'unverified') {
    return <Navigate to="/auth/verify-email" state={location.state} replace />;
  }

  if (accountGate === 'restricted') {
    return <Navigate to="/auth/status" replace />;
  }

  if (accountGate === 'onboarding') {
    return (
      <Navigate
        to="/onboarding"
        state={{ from: location.pathname + location.search }}
        replace
      />
    );
  }

  return <Outlet />;
}

export function PublicOnlyAuthRoute({ children }: { children: React.ReactNode }) {
  const { accountGate } = useFirebase();
  const location = useLocation();
  const returnTo = getSafeReturnPath(location.state);

  if (accountGate === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--riven-bg-canvas)]">
        <LoadingState label="Checking session..." />
      </div>
    );
  }

  if (accountGate === 'unverified') {
    return <Navigate to="/auth/verify-email" state={location.state} replace />;
  }

  if (accountGate === 'restricted') {
    return <Navigate to="/auth/status" replace />;
  }

  if (accountGate === 'onboarding') {
    return <Navigate to="/onboarding" state={location.state} replace />;
  }

  if (accountGate === 'active') {
    return <Navigate to={returnTo} replace />;
  }

  return <>{children}</>;
}
