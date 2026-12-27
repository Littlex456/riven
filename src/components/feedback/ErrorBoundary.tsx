import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { Button } from '../ui/Button';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  title: string;
  message: string;
  canReload: boolean;
}

function formatReadableError(error: Error): { title: string; message: string; canReload: boolean } {
  const raw = error.message || '';
  const lower = raw.toLowerCase();

  if (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror') ||
    lower.includes('importing a module script failed')
  ) {
    return {
      title: 'A new version of RIVEN is available',
      message: 'This page could not load an updated file. Reload the page to switch to the latest version.',
      canReload: true,
    };
  }

  if (lower.includes('auth/invalid-api-key') || lower.includes('auth/configuration-not-found')) {
    return {
      title: 'Sign-in service is not configured',
      message:
        'Firebase authentication settings are missing or invalid for this deployment. Check your environment variables and redeploy.',
      canReload: true,
    };
  }

  if (lower.includes('auth/unauthorized-domain')) {
    return {
      title: 'Domain is not authorized for sign-in',
      message:
        'Add this website domain under Firebase Console → Authentication → Settings → Authorized domains, then try again.',
      canReload: true,
    };
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('the client is offline')) {
    return {
      title: 'Connection lost',
      message: 'Please check your internet connection and try reloading the page.',
      canReload: true,
    };
  }

  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && parsed.error && parsed.operationType) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return {
          title: 'You do not have access to this item',
          message: 'Please make sure you are signed in to the right account, or return home.',
          canReload: false,
        };
      }
      return {
        title: 'Could not sync data',
        message: `We ran into a problem while trying to ${parsed.operationType} data. Please try again in a moment.`,
        canReload: true,
      };
    }
  } catch {
    // Non-JSON error message
  }

  return {
    title: 'Something went wrong in RIVEN',
    message: 'An unexpected error interrupted this screen. Reload the page or head back home to continue.',
    canReload: true,
  };
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    title: '',
    message: '',
    canReload: true,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const readable = formatReadableError(error);
    return { hasError: true, ...readable };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('RIVEN ErrorBoundary caught error:', error, info);
  }

  private handleReload = (): void => {
    this.setState({ hasError: false, title: '', message: '', canReload: true });
    window.location.reload();
  };

  private handleReset = (): void => {
    this.setState({ hasError: false, title: '', message: '', canReload: true });
    window.location.assign('/');
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]">
        <div className="w-full max-w-md p-6 rounded-[var(--riven-radius-xl)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)]">
          <div className="flex items-center gap-3 text-[var(--riven-danger)]">
            <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
            <h1 className="text-base font-semibold text-[var(--riven-text-primary)]">
              {this.state.title}
            </h1>
          </div>
          <p className="mt-3 text-sm text-[var(--riven-text-secondary)] leading-relaxed break-words">
            {this.state.message}
          </p>
          <div className="mt-5 flex items-center justify-end gap-2.5">
            {this.state.canReload && (
              <Button variant="secondary" onClick={this.handleReload}>
                <RotateCw className="size-4" aria-hidden="true" />
                Reload
              </Button>
            )}
            <Button onClick={this.handleReset}>Return to Home</Button>
          </div>
        </div>
      </div>
    );
  }
}
