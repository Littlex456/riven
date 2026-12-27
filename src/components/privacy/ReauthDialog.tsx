import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import {
  getCurrentAuthProviderKind,
  reauthenticateCurrentUser,
} from '../../services/privacyService';
import { useFirebase } from '../../app/providers/FirebaseProvider';

export interface ReauthDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  onAuthenticated: () => void | Promise<void>;
}

function mapReauthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
    return 'Incorrect password. Please try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Verification was cancelled before completion.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up blocked by browser. Allow pop-ups and try again.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Wait a few minutes and try again.';
  }
  if (code === 'auth/user-mismatch') {
    return 'Please select the same Google account that is currently signed in.';
  }
  return err instanceof Error ? err.message : 'Unable to verify your identity.';
}

export function ReauthDialog({
  open,
  onClose,
  title = 'Confirm your identity',
  description = 'For your security, verify your account before requesting sensitive privacy actions like data exports or account deletion.',
  onAuthenticated,
}: ReauthDialogProps) {
  const { user } = useFirebase();
  const providerKind = getCurrentAuthProviderKind();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (busy) return;
    setPassword('');
    setError(null);
    onClose();
  };

  const handleGoogleVerify = async () => {
    setError(null);
    setBusy(true);
    try {
      await reauthenticateCurrentUser({ method: 'google' });
      setPassword('');
      onClose();
      await onAuthenticated();
    } catch (err) {
      setError(mapReauthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!password.trim()) {
      setError('Enter your current password.');
      return;
    }
    setBusy(true);
    try {
      await reauthenticateCurrentUser({ method: 'password', password });
      setPassword('');
      onClose();
      await onAuthenticated();
    } catch (err) {
      setError(mapReauthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={handleClose} title={title} description={description}>
      <div className="flex flex-col gap-4">
        {user?.email && (
          <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
            <ShieldCheck className="size-4 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--riven-text-muted)]">Signed in as</p>
              <p className="text-xs font-mono text-[var(--riven-text-primary)] truncate">
                {user.email}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="px-3 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        {providerKind === 'google' ? (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-[var(--riven-text-secondary)]">
              Continue with Google to refresh your session verification for the next 10 minutes.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={handleClose} disabled={busy}>
                Cancel
              </Button>
              <Button size="sm" loading={busy} onClick={() => void handleGoogleVerify()}>
                Verify with Google
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handlePasswordSubmit(e)} className="flex flex-col gap-3">
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftAdornment={<Lock className="size-4" />}
              placeholder="Enter your password"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" size="sm" onClick={handleClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Verify identity
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
