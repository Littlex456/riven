import { useState } from 'react';
import { BookOpen, Hand, RotateCcw, Smartphone, Vibrate } from 'lucide-react';
import { useGestures } from '../../app/providers/GestureProvider';
import {
  SHAKE_ACTION_OPTIONS,
  SWIPE_LEFT_ACTION_OPTIONS,
  type GesturePreferences,
  type GestureSensitivity,
  type ShakeAction,
  type SwipeLeftMessageAction,
} from '../../constants/gestures';
import { ALLOWED_REACTION_EMOJIS } from '../../lib/validation/primitives';
import { cn } from '../../lib/utilities/cn';
import { Button } from '../ui/Button';
import { Surface } from '../ui/Surface';
import { GestureTutorialDialog } from './GestureTutorialDialog';

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function ToggleRow({ id, label, description, checked, disabled, onChange }: ToggleRowProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex items-start justify-between gap-4 py-2.5 cursor-pointer',
        disabled && 'opacity-50 cursor-not-allowed'
      )}
    >
      <div className="min-w-0">
        <span className="block text-xs font-medium text-[var(--riven-text-primary)]">{label}</span>
        <span className="block text-[11px] text-[var(--riven-text-muted)] mt-0.5">{description}</span>
      </div>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 accent-[var(--riven-accent)] shrink-0"
      />
    </label>
  );
}

export function GestureSettingsPanel() {
  const {
    prefs,
    prefersReducedMotion,
    hapticsSupported,
    savingPrefs,
    motionPermissionState,
    haptic,
    updatePrefs,
    resetPrefs,
    requestMotionPermission,
  } = useGestures();

  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const setBool = (key: keyof GesturePreferences) => (val: boolean) => {
    void updatePrefs({ [key]: val } as Partial<GesturePreferences>);
  };

  const handleTestHaptic = () => {
    haptic('success');
    setStatusMsg(
      hapticsSupported
        ? 'Played a short vibration test.'
        : 'Haptic vibration is not supported on this device or browser.'
    );
    window.setTimeout(() => setStatusMsg(null), 2600);
  };

  const handleRequestMotion = async () => {
    const res = await requestMotionPermission();
    if (res === 'granted') {
      setStatusMsg('Motion access enabled for Shake gestures.');
    } else if (res === 'denied') {
      setStatusMsg('Motion access was declined. You can still use Quick Actions from menus.');
    } else {
      setStatusMsg('Motion sensors are unavailable on this device.');
    }
    window.setTimeout(() => setStatusMsg(null), 3200);
  };

  const disabledAll = !prefs.enabled;

  return (
    <Surface padding="md" className="flex flex-col gap-5">
      <div className="pb-4 border-b border-[var(--riven-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Hand className="size-5 text-[var(--riven-accent)] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              Appearance &amp; Interaction · Gestures
            </h2>
            <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
              Customize touch shortcuts, motion actions, haptics, and animations. Every gesture has a button alternative.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<BookOpen className="size-3.5" />}
            onClick={() => setTutorialOpen(true)}
          >
            Try tutorial
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<RotateCcw className="size-3.5" />}
            onClick={() => void resetPrefs()}
            disabled={savingPrefs}
          >
            Reset defaults
          </Button>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="rounded-lg border border-[var(--riven-border)] bg-[var(--riven-accent-soft)] px-3 py-2 text-xs text-[var(--riven-text-primary)]"
        >
          {statusMsg}
        </div>
      )}

      {/* Master toggle */}
      <div className="border-b border-[var(--riven-border)] pb-2">
        <ToggleRow
          id="gestures-master"
          label="Enable touch gestures"
          description="Turn all swipe, double-tap, long-press, and motion shortcuts on or off."
          checked={prefs.enabled}
          onChange={setBool('enabled')}
        />
      </div>

      {/* Messaging Gestures */}
      <div className="flex flex-col divide-y divide-[var(--riven-border)]/70">
        <h3 className="pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
          Messaging &amp; Inbox
        </h3>
        <ToggleRow
          id="g-swipe-reply"
          label="Swipe right to reply"
          description="Slide a message right to quote it and focus the composer."
          checked={prefs.swipeReplyEnabled}
          disabled={disabledAll}
          onChange={setBool('swipeReplyEnabled')}
        />
        <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-medium text-[var(--riven-text-primary)]">
              Swipe left action on messages
            </span>
            <span className="block text-[11px] text-[var(--riven-text-muted)]">
              Choose what happens when you swipe a message left.
            </span>
          </div>
          <select
            value={prefs.swipeLeftMessageAction}
            disabled={disabledAll}
            onChange={(e) =>
              void updatePrefs({ swipeLeftMessageAction: e.target.value as SwipeLeftMessageAction })
            }
            aria-label="Swipe left action on messages"
            className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
          >
            {SWIPE_LEFT_ACTION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <ToggleRow
          id="g-double-tap"
          label="Double-tap quick reaction"
          description="Double-tap any message bubble or Moment to toggle your default emoji."
          checked={prefs.doubleTapMessageEnabled}
          disabled={disabledAll}
          onChange={setBool('doubleTapMessageEnabled')}
        />
        <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-medium text-[var(--riven-text-primary)]">
              Default quick reaction emoji
            </span>
            <span className="block text-[11px] text-[var(--riven-text-muted)]">
              Used when double-tapping messages and Moments.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {ALLOWED_REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                disabled={disabledAll}
                onClick={() => void updatePrefs({ quickReactionEmoji: emoji })}
                aria-label={`Set quick reaction to ${emoji}`}
                className={cn(
                  'size-8 rounded-full border text-sm cursor-pointer transition',
                  prefs.quickReactionEmoji === emoji
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                    : 'border-[var(--riven-border)] hover:bg-[var(--riven-bg-subtle)]'
                )}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
        <ToggleRow
          id="g-long-press"
          label="Long-press message menu"
          description="Hold a message to open reply, bookmark, copy, reactions, and Save to Memory."
          checked={prefs.longPressMessageEnabled}
          disabled={disabledAll}
          onChange={setBool('longPressMessageEnabled')}
        />
        <ToggleRow
          id="g-conv-swipe"
          label="Swipe inbox conversations"
          description="Slide a chat left for Read/Unread, Pin, Mute, and Archive (never delete)."
          checked={prefs.conversationSwipeEnabled}
          disabled={disabledAll}
          onChange={setBool('conversationSwipeEnabled')}
        />
        <ToggleRow
          id="g-conv-switch"
          label="Swipe header to switch chats"
          description="Swipe left or right on the conversation header to jump between recent chats."
          checked={prefs.conversationSwitchEnabled}
          disabled={disabledAll}
          onChange={setBool('conversationSwitchEnabled')}
        />
        <ToggleRow
          id="g-focus"
          label="Two-finger Focus mute"
          description="Hold two fingers on a chat header to mute notifications for 1 hour."
          checked={prefs.focusGestureEnabled}
          disabled={disabledAll}
          onChange={setBool('focusGestureEnabled')}
        />
        <ToggleRow
          id="g-memory"
          label="Save to Memory shortcut"
          description="Show Save to Memory in message menus and swipe-left options (always requires review)."
          checked={prefs.memoryGestureEnabled}
          disabled={disabledAll}
          onChange={setBool('memoryGestureEnabled')}
        />
      </div>

      {/* Navigation & Moments */}
      <div className="flex flex-col divide-y divide-[var(--riven-border)]/70">
        <h3 className="pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
          Navigation &amp; Moments
        </h3>
        <ToggleRow
          id="g-nav-swipe"
          label="Swipe between main tabs"
          description="Swipe horizontally across Discover, Communities, and Moments (edge back-swipe preserved)."
          checked={prefs.navSwipeEnabled}
          disabled={disabledAll}
          onChange={setBool('navSwipeEnabled')}
        />
        <ToggleRow
          id="g-pull-refresh"
          label="Pull to refresh"
          description="Pull down at the top of Chats, Discover, Communities, and Moments to reload."
          checked={prefs.pullToRefreshEnabled}
          disabled={disabledAll}
          onChange={setBool('pullToRefreshEnabled')}
        />
        <ToggleRow
          id="g-swipe-search"
          label="Swipe down for chat search"
          description="A short downward swipe at the top of Chats focuses the search field."
          checked={prefs.swipeDownSearchEnabled}
          disabled={disabledAll}
          onChange={setBool('swipeDownSearchEnabled')}
        />
        <ToggleRow
          id="g-double-nav-top"
          label="Double-tap active tab for top"
          description="Double-tap the currently selected bottom navigation icon to scroll back to the top."
          checked={prefs.doubleTapNavTopEnabled}
          disabled={disabledAll}
          onChange={setBool('doubleTapNavTopEnabled')}
        />
        <ToggleRow
          id="g-moments"
          label="Moments viewer gestures"
          description="Swipe between stacks, hold to pause, swipe up for profile, and swipe down to close."
          checked={prefs.momentsGesturesEnabled}
          disabled={disabledAll}
          onChange={setBool('momentsGesturesEnabled')}
        />
      </div>

      {/* Exclusive Touch & Motion */}
      <div className="flex flex-col divide-y divide-[var(--riven-border)]/70">
        <h3 className="pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
          Quick Capture, Drawing &amp; Shake
        </h3>
        <ToggleRow
          id="g-gesture-react"
          label="Touch-stroke reaction pad"
          description="Draw a heart, check, or circle on a touch pad (never uses your camera)."
          checked={prefs.gestureReactionsEnabled}
          disabled={disabledAll}
          onChange={setBool('gestureReactionsEnabled')}
        />
        <ToggleRow
          id="g-quick-capture"
          label="Circle to open Moment composer"
          description="Draw a circle on empty background canvas to open the composer (never auto-posts)."
          checked={prefs.quickCaptureEnabled}
          disabled={disabledAll}
          onChange={setBool('quickCaptureEnabled')}
        />
        <ToggleRow
          id="g-shake"
          label="Quick Shake shortcut"
          description="Shake your phone firmly twice to launch your chosen shortcut."
          checked={prefs.shakeEnabled}
          disabled={disabledAll}
          onChange={setBool('shakeEnabled')}
        />
        <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-medium text-[var(--riven-text-primary)]">
              Shake action
            </span>
            <span className="block text-[11px] text-[var(--riven-text-muted)]">
              Choose what happens when you shake your device.
            </span>
          </div>
          <select
            value={prefs.shakeAction}
            disabled={disabledAll || !prefs.shakeEnabled}
            onChange={(e) => void updatePrefs({ shakeAction: e.target.value as ShakeAction })}
            aria-label="Shake action"
            className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
          >
            {SHAKE_ACTION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        {motionPermissionState === 'prompt' && (
          <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--riven-text-muted)] inline-flex items-center gap-1.5">
              <Smartphone className="size-3.5" />
              iOS requires permission before detecting device shakes.
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleRequestMotion()}
            >
              Enable motion access
            </Button>
          </div>
        )}
      </div>

      {/* Feel & Accessibility */}
      <div className="flex flex-col divide-y divide-[var(--riven-border)]/70">
        <h3 className="pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
          Sensitivity, Haptics &amp; Motion
        </h3>
        <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-medium text-[var(--riven-text-primary)]">
              Gesture sensitivity
            </span>
            <span className="block text-[11px] text-[var(--riven-text-muted)]">
              Controls how far you need to swipe or pull before an action activates.
            </span>
          </div>
          <div className="inline-flex rounded-lg border border-[var(--riven-border)] p-0.5 bg-[var(--riven-bg-subtle)]">
            {(['low', 'normal', 'high'] as GestureSensitivity[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                disabled={disabledAll}
                onClick={() => void updatePrefs({ sensitivity: lvl })}
                className={cn(
                  'px-3 py-1 rounded-md text-xs font-medium capitalize cursor-pointer',
                  prefs.sensitivity === lvl
                    ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-xs'
                    : 'text-[var(--riven-text-muted)]'
                )}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
        <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="g-haptics" className="flex items-start gap-2.5 cursor-pointer">
            <input
              id="g-haptics"
              type="checkbox"
              checked={prefs.hapticsEnabled}
              disabled={disabledAll}
              onChange={(e) => void updatePrefs({ hapticsEnabled: e.target.checked })}
              className="mt-0.5 size-4 accent-[var(--riven-accent)]"
            />
            <div>
              <span className="block text-xs font-medium text-[var(--riven-text-primary)]">
                Haptic feedback
              </span>
              <span className="block text-[11px] text-[var(--riven-text-muted)]">
                {hapticsSupported
                  ? 'Subtle vibration cues when supported actions trigger.'
                  : 'Not supported by this browser or device.'}
              </span>
            </div>
          </label>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Vibrate className="size-3.5" />}
            onClick={handleTestHaptic}
          >
            Test
          </Button>
        </div>
        <ToggleRow
          id="g-animations"
          label="Gesture animations"
          description={
            prefersReducedMotion
              ? 'Your device reduced-motion setting is active and automatically respected.'
              : 'Smooth spring transitions during swipes, bursts, and pulls.'
          }
          checked={prefs.animationsEnabled && !prefersReducedMotion}
          disabled={disabledAll || prefersReducedMotion}
          onChange={setBool('animationsEnabled')}
        />
      </div>

      <GestureTutorialDialog open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </Surface>
  );
}
