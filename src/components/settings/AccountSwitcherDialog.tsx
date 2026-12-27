import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  KeyRound,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { logoutUser, mapAuthError } from '../../services/authService';
import {
  removeSavedAccount,
  signOutAllAccounts,
  subscribeSavedAccounts,
  switchToGoogleAccount,
  switchToPasswordAccount,
} from '../../services/multiAccountService';
import type { SavedAccountSummary } from '../../types/domain';
import { cn } from '../../lib/utilities/cn';

function statusLabel(status: SavedAccountSummary['accountStatus']): string {
  if (status === 'onboarding_incomplete') return 'Setup pending';
  if (status === 'deactivated') return 'Deactivated';
  if (status === 'suspended') return 'Suspended';
  if (status === 'deletion_pending') return 'Deletion pending';
  return 'Active';
}

export function AccountSwitcherDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user } = useFirebase();
  const [accounts, setAccounts] = useState<SavedAccountSummary[]>([]);
  const [passwordTarget, setPasswordTarget] = useState<SavedAccountSummary | null>(null);
  const [addPasswordOpen, setAddPasswordOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeSavedAccounts(setAccounts), []);

  useEffect(() => {
    if (!open) {
      setPasswordTarget(null);
      setAddPasswordOpen(false);
      setEmailInput('');
      setPasswordInput('');
      setError(null);
    }
  }, [open]);

  const handleSwitch = async (account: SavedAccountSummary) => {
    if (account.uid === user?.uid) {
      onClose();
      return;
    }
    setError(null);
    if (account.provider === 'password') {
      setAddPasswordOpen(false);
      setPasswordTarget(account);
      setEmailInput(account.email);
      setPasswordInput('');
      return;
    }
    setBusyKey(account.uid);
    try {
      await switchToGoogleAccount(account.email || undefined);
      onClose();
    } catch (err) {
      setError(mapAuthError(err, 'login'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddGoogle = async () => {
    setError(null);
    setBusyKey('add-google');
    try {
      await switchToGoogleAccount();
      onClose();
    } catch (err) {
      setError(mapAuthError(err, 'login'));
    } finally {
      setBusyKey(null);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const email = (passwordTarget?.email || emailInput).trim();
    if (!email || !passwordInput) {
      setError('Enter both your email address and password.');
      return;
    }
    setError(null);
    setBusyKey('password-submit');
    try {
      await switchToPasswordAccount(email, passwordInput);
      onClose();
    } catch (err) {
      setError(mapAuthError(err, 'login'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSignOutCurrent = async () => {
    setError(null);
    setBusyKey('signout-current');
    try {
      await logoutUser();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSignOutAll = async () => {
    setError(null);
    setBusyKey('signout-all');
    try {
      await signOutAllAccounts();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out all accounts.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Switch account"
      description="Quickly switch between saved RIVEN accounts on this device. Each account keeps isolated chats, drafts, theme, and notifications."
    >
      <div className="flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        <div className="flex items-start gap-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/70 p-2.5 text-[11px] text-[var(--riven-text-secondary)]">
          <ShieldCheck className="size-4 text-[var(--riven-accent)] shrink-0 mt-0.5" />
          <p>
            Passwords and session tokens are never stored on your device. Switching accounts asks you to sign in again to stay secure.
          </p>
        </div>

        {(passwordTarget || addPasswordOpen) ? (
          <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--riven-text-primary)]">
              <KeyRound className="size-4 text-[var(--riven-accent)]" />
              <span>
                {passwordTarget
                  ? `Re-authenticate ${passwordTarget.displayName}`
                  : 'Sign in with another email account'}
              </span>
            </div>
            <Input
              label="Email"
              type="email"
              value={passwordTarget ? passwordTarget.email : emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              disabled={Boolean(passwordTarget)}
              autoComplete="email"
            />
            <Input
              label="Password"
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              autoComplete="current-password"
              placeholder="Enter password"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPasswordTarget(null);
                  setAddPasswordOpen(false);
                  setError(null);
                }}
              >
                Back
              </Button>
              <Button type="submit" size="sm" loading={busyKey === 'password-submit'}>
                Sign in &amp; switch
              </Button>
            </div>
          </form>
        ) : (
          <>
            {accounts.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--riven-text-muted)]">
                No saved accounts on this device yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] max-h-[260px] overflow-y-auto">
                {accounts.map((account) => {
                  const isActive = account.uid === user?.uid;
                  return (
                    <li
                      key={account.uid}
                      className={cn(
                        'p-3 flex items-center justify-between gap-2.5',
                        isActive && 'bg-[var(--riven-accent-soft)]/50'
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          name={account.displayName || account.username || 'RIVEN'}
                          src={account.avatarUrl || undefined}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                              {account.displayName}
                            </p>
                            {isActive && (
                              <CheckCircle2
                                className="size-3.5 text-[var(--riven-accent)] shrink-0"
                                aria-label="Current active account"
                              />
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate">
                            {account.username ? `@${account.username}` : account.email} · {statusLabel(account.accountStatus)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isActive && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            loading={busyKey === account.uid}
                            leftIcon={<ArrowLeftRight className="size-3" />}
                            onClick={() => void handleSwitch(account)}
                          >
                            Switch
                          </Button>
                        )}
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => removeSavedAccount(account.uid)}
                            aria-label={`Remove ${account.displayName} from saved accounts`}
                            title="Remove from device"
                            className="p-2 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={busyKey === 'add-google'}
                leftIcon={<UserPlus className="size-3.5" />}
                onClick={() => void handleAddGoogle()}
              >
                Add Google account
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="size-3.5" />}
                onClick={() => {
                  setError(null);
                  setEmailInput('');
                  setPasswordInput('');
                  setAddPasswordOpen(true);
                }}
              >
                Add email account
              </Button>
            </div>
          </>
        )}

        <div className="pt-3 border-t border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={busyKey === 'signout-current'}
            leftIcon={<LogOut className="size-3.5" />}
            onClick={() => void handleSignOutCurrent()}
          >
            Sign out current
          </Button>
          {accounts.length > 0 && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={busyKey === 'signout-all'}
              onClick={() => void handleSignOutAll()}
            >
              Sign out &amp; clear all
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
