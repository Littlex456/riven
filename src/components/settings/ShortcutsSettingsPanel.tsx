import { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { RotateCcw, Sparkles } from 'lucide-react';
import {
  ALL_SHORTCUT_POSITIONS,
  DEFAULT_FLOATING_SHORTCUT_PREFERENCES,
  normalizeShortcutPreferences,
  readLocalShortcutPreferences,
  SHORTCUT_POSITION_LABELS,
  writeLocalShortcutPreferences,
} from '../../constants/shortcuts';
import { db } from '../../lib/firebase/client';
import { cn } from '../../lib/utilities/cn';
import type {
  FloatingShortcutPreferences,
  ShortcutPosition,
  UserSettings,
} from '../../types/domain';
import { Button } from '../ui/Button';
import { Surface } from '../ui/Surface';
import { Toggle } from '../ui/Toggle';

export function ShortcutsSettingsPanel({
  uid,
  settings,
  onSaved,
}: {
  uid: string;
  settings: UserSettings | null;
  onSaved?: () => Promise<void> | void;
}) {
  const [prefs, setPrefs] = useState<FloatingShortcutPreferences>(() =>
    settings?.shortcut_preferences
      ? normalizeShortcutPreferences(settings.shortcut_preferences)
      : readLocalShortcutPreferences()
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (settings?.shortcut_preferences) {
      const normalized = normalizeShortcutPreferences(settings.shortcut_preferences);
      setPrefs(normalized);
      writeLocalShortcutPreferences(normalized);
    }
  }, [settings?.shortcut_preferences]);

  const persist = async (next: FloatingShortcutPreferences) => {
    setPrefs(next);
    writeLocalShortcutPreferences(next);
    setSavedMsg(null);
    if (!uid) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'userSettings', uid),
        {
          uid,
          shortcut_preferences: next,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSavedMsg('Saved');
      window.setTimeout(() => setSavedMsg(null), 2000);
      await onSaved?.();
    } catch {
      setSavedMsg('Saved on this device');
    } finally {
      setSaving(false);
    }
  };

  const setPosition = (position: ShortcutPosition) => {
    void persist({ ...prefs, position });
  };

  const resetDefaults = () => {
    void persist(normalizeShortcutPreferences(DEFAULT_FLOATING_SHORTCUT_PREFERENCES));
  };

  return (
    <Surface className="p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="size-9 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
            <Sparkles className="size-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Assistant &amp; Memory button
            </h3>
            <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
              Quickly open your Personal Assistant or Memory Vault from any screen.
            </p>
          </div>
        </div>
        {savedMsg && (
          <span className="text-[11px] font-medium text-[var(--riven-accent)] shrink-0">
            {savedMsg}
          </span>
        )}
      </div>

      <Toggle
        checked={prefs.enabled}
        onChange={(checked) => void persist({ ...prefs, enabled: checked })}
        label="Show floating Assistant & Memory button"
        description="Automatically hides on Assistant/Memory screens, active calls, and open mobile chat threads."
      />

      {prefs.enabled && (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--riven-text-secondary)]">
              Preferred screen position
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ALL_SHORTCUT_POSITIONS.map((pos) => {
                const active = prefs.position === pos;
                return (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setPosition(pos)}
                    className={cn(
                      'min-h-[38px] px-3 rounded-[var(--riven-radius-sm)] border text-xs font-medium cursor-pointer transition-colors',
                      active
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                    )}
                  >
                    {SHORTCUT_POSITION_LABELS[pos]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={resetDefaults}
            >
              <RotateCcw className="size-3.5 mr-1.5" />
              Reset defaults
            </Button>
          </div>
        </>
      )}
    </Surface>
  );
}
