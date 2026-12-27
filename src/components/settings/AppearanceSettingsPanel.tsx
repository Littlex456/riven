import { useState } from 'react';
import { Bell, Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useTheme } from '../../app/providers/ThemeProvider';
import { Button } from '../ui/Button';
import { Surface } from '../ui/Surface';
import { ACCENT_COLORS } from '../../constants/personalization';
import { db } from '../../lib/firebase/client';
import { handleFirestoreError, OperationType } from '../../lib/firebase/errorHandler';
import { cn } from '../../lib/utilities/cn';
import type { AccentColorId, ThemePreference } from '../../types/domain';

const THEME_MODES: ReadonlyArray<{
  id: ThemePreference;
  label: string;
  description: string;
  icon: typeof Sun;
}> = [
  { id: 'light', label: 'Light', description: 'Crisp alabaster canvas', icon: Sun },
  { id: 'dark', label: 'Dark', description: 'Obsidian graphite canvas', icon: Moon },
  { id: 'system', label: 'System', description: 'Follow device setting', icon: Monitor },
];

export function AppearanceSettingsPanel({
  uid,
  onSynced,
}: {
  uid: string;
  onSynced?: () => Promise<void> | void;
}) {
  const { preference, accent, resolvedTheme, setPreference, setAccent } = useTheme();
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const persistTheme = async (nextPref: ThemePreference, nextAccent: AccentColorId) => {
    setError(null);
    setSavedNotice(null);
    setPreference(nextPref, uid);
    setAccent(nextAccent, uid);

    if (!uid) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'userSettings', uid), {
        theme_preference: nextPref,
        accent_color: nextAccent,
        updatedAt: serverTimestamp(),
      });
      await onSynced?.();
      setSavedNotice('Appearance synced across your devices.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `userSettings/${uid}`);
      setError('Saved on this device, but cloud sync failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Surface padding="md" className="flex flex-col gap-5">
      <div className="pb-4 border-b border-[var(--riven-border)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Palette className="size-4 text-[var(--riven-accent)]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              Themes &amp; Appearance
            </h2>
            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
              Choose light, dark, or system appearance and an accessible RIVEN accent palette.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono text-[var(--riven-text-muted)] shrink-0">
          {resolvedTheme === 'dark' ? 'Dark active' : 'Light active'}
        </span>
      </div>

      {savedNotice && (
        <p role="status" className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-accent)]/30 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]">
          {savedNotice}
        </p>
      )}
      {error && (
        <p role="alert" className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]">
          {error}
        </p>
      )}

      {/* Theme Mode Selector */}
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-[var(--riven-text-primary)]">Theme mode</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {THEME_MODES.map(({ id, label, description, icon: Icon }) => {
            const active = preference === id;
            return (
              <button
                key={id}
                type="button"
                disabled={saving}
                aria-pressed={active}
                onClick={() => void persistTheme(id, accent)}
                className={cn(
                  'p-3 rounded-[var(--riven-radius-md)] border text-left flex items-start justify-between gap-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--riven-accent)]',
                  active
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                    : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] hover:bg-[var(--riven-bg-subtle)]'
                )}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon
                    className={cn(
                      'size-4 mt-0.5 shrink-0',
                      active ? 'text-[var(--riven-accent)]' : 'text-[var(--riven-text-muted)]'
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--riven-text-primary)]">{label}</p>
                    <p className="text-[11px] text-[var(--riven-text-muted)]">{description}</p>
                  </div>
                </div>
                {active && <Check className="size-4 text-[var(--riven-accent)] shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Controlled Accent Color Selector */}
      <div className="flex flex-col gap-2.5">
        <div>
          <p className="text-xs font-semibold text-[var(--riven-text-primary)]">Accent color</p>
          <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5">
            Every option is tuned for readable contrast in both light and dark themes.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {ACCENT_COLORS.map((item) => {
            const active = accent === item.id;
            const swatch = resolvedTheme === 'dark' ? item.darkHex : item.lightHex;
            return (
              <button
                key={item.id}
                type="button"
                disabled={saving}
                aria-pressed={active}
                onClick={() => void persistTheme(preference, item.id)}
                className={cn(
                  'p-3 rounded-[var(--riven-radius-md)] border text-left flex items-center gap-3 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--riven-accent)]',
                  active
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                    : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] hover:bg-[var(--riven-bg-subtle)]'
                )}
              >
                <span
                  aria-hidden="true"
                  className="size-7 rounded-full border border-black/10 dark:border-white/15 shrink-0 inline-flex items-center justify-center"
                  style={{ backgroundColor: swatch }}
                >
                  {active && <Check className="size-3.5 text-white dark:text-slate-950" />}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                    {item.label}
                  </p>
                  <p className="text-[10px] text-[var(--riven-text-muted)] line-clamp-1">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Preview */}
      <div className="pt-4 border-t border-[var(--riven-border)]">
        <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-2.5">Live preview</p>
        <div className="p-4 rounded-[var(--riven-radius-lg)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[var(--riven-text-secondary)]">
              <span className="size-7 rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center">
                <Bell className="size-3.5" aria-hidden="true" />
              </span>
              <div>
                <p className="font-semibold text-[var(--riven-text-primary)]">RIVEN Notification</p>
                <p className="text-[11px] text-[var(--riven-text-muted)]">Alex shared a note in Design Sync</p>
              </div>
            </div>
            <Button type="button" variant="primary" size="sm">
              Reply
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            <div className="self-start max-w-[80%] px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]">
              Ready to review the updated layout?
            </div>
            <div className="self-end max-w-[80%] px-3 py-2 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs">
              Looks sharp and readable in both modes.
            </div>
          </div>
        </div>
      </div>
    </Surface>
  );
}
