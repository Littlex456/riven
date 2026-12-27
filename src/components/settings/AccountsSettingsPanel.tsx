import { useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, LogOut, Trash2, Users } from 'lucide-react';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Surface } from '../ui/Surface';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import {
  removeSavedAccount,
  signOutAllAccounts,
  subscribeSavedAccounts,
} from '../../services/multiAccountService';
import type { SavedAccountSummary } from '../../types/domain';
import { AccountSwitcherDialog } from './AccountSwitcherDialog';

export function AccountsSettingsPanel() {
  const { user } = useFirebase();
  const [accounts, setAccounts] = useState<SavedAccountSummary[]>([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => subscribeSavedAccounts(setAccounts), []);

  const handleSignOutAll = async () => {
    setClearing(true);
    try {
      await signOutAllAccounts();
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <Surface padding="md" className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--riven-border)]">
          <div className="flex items-start gap-2.5">
            <div className="size-9 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
              <Users className="size-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                Accounts on this device
              </h2>
              <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                Switch between accounts with isolated chats, drafts, theme, and notification rules.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<ArrowLeftRight className="size-3.5" />}
            onClick={() => setSwitcherOpen(true)}
            className="shrink-0"
          >
            Switch or add
          </Button>
        </div>

        {accounts.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)]">
            Your active account will appear here once loaded.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)]">
            {accounts.map((acc) => {
              const isActive = acc.uid === user?.uid;
              return (
                <li key={acc.uid} className="p-3 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      name={acc.displayName || acc.username || 'RIVEN'}
                      src={acc.avatarUrl || undefined}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                          {acc.displayName}
                        </p>
                        {isActive && (
                          <CheckCircle2 className="size-3.5 text-[var(--riven-accent)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate">
                        {acc.username ? `@${acc.username}` : acc.email} · {acc.provider === 'google' ? 'Google' : 'Email'}
                      </p>
                    </div>
                  </div>

                  {!isActive && (
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setSwitcherOpen(true)}
                      >
                        Switch
                      </Button>
                      <button
                        type="button"
                        onClick={() => removeSavedAccount(acc.uid)}
                        aria-label={`Remove ${acc.displayName}`}
                        className="p-2 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-[var(--riven-text-muted)]">
            Only basic account labels are stored locally; passwords and tokens are never saved.
          </p>
          {accounts.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={clearing}
              leftIcon={<LogOut className="size-3.5" />}
              onClick={() => void handleSignOutAll()}
              className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
            >
              Sign out all
            </Button>
          )}
        </div>
      </Surface>

      <AccountSwitcherDialog open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
    </>
  );
}
