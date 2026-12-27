export type SwipeLeftMessageAction = 'react' | 'reply' | 'save' | 'memory' | 'none';
export type ShakeAction = 'new_chat' | 'new_moment' | 'assistant' | 'quick_actions';
export type GestureSensitivity = 'low' | 'normal' | 'high';

export interface GesturePreferences {
  enabled: boolean;
  swipeReplyEnabled: boolean;
  swipeLeftMessageAction: SwipeLeftMessageAction;
  doubleTapMessageEnabled: boolean;
  quickReactionEmoji: string;
  longPressMessageEnabled: boolean;
  conversationSwipeEnabled: boolean;
  navSwipeEnabled: boolean;
  pullToRefreshEnabled: boolean;
  swipeDownSearchEnabled: boolean;
  doubleTapNavTopEnabled: boolean;
  momentsGesturesEnabled: boolean;
  shakeEnabled: boolean;
  shakeAction: ShakeAction;
  gestureReactionsEnabled: boolean;
  quickCaptureEnabled: boolean;
  conversationSwitchEnabled: boolean;
  focusGestureEnabled: boolean;
  memoryGestureEnabled: boolean;
  sensitivity: GestureSensitivity;
  hapticsEnabled: boolean;
  animationsEnabled: boolean;
}

export const DEFAULT_GESTURE_PREFERENCES: GesturePreferences = {
  enabled: true,
  swipeReplyEnabled: true,
  swipeLeftMessageAction: 'react',
  doubleTapMessageEnabled: true,
  quickReactionEmoji: '❤️',
  longPressMessageEnabled: true,
  conversationSwipeEnabled: true,
  navSwipeEnabled: true,
  pullToRefreshEnabled: true,
  swipeDownSearchEnabled: true,
  doubleTapNavTopEnabled: true,
  momentsGesturesEnabled: true,
  shakeEnabled: true,
  shakeAction: 'new_chat',
  gestureReactionsEnabled: true,
  quickCaptureEnabled: true,
  conversationSwitchEnabled: true,
  focusGestureEnabled: true,
  memoryGestureEnabled: true,
  sensitivity: 'normal',
  hapticsEnabled: true,
  animationsEnabled: true,
};

export interface GestureThresholds {
  swipeTriggerPx: number;
  swipeRevealPx: number;
  navSwipePx: number;
  pullRefreshPx: number;
  shakeDelta: number;
  longPressMs: number;
  doubleTapMs: number;
  moveSlopPx: number;
  edgeGuardPx: number;
}

export function getGestureThresholds(sensitivity: GestureSensitivity): GestureThresholds {
  const scale = sensitivity === 'high' ? 0.78 : sensitivity === 'low' ? 1.28 : 1;
  return {
    swipeTriggerPx: Math.round(64 * scale),
    swipeRevealPx: Math.round(72 * scale),
    navSwipePx: Math.round(76 * scale),
    pullRefreshPx: Math.round(68 * scale),
    shakeDelta: Math.round(18 * scale),
    longPressMs: 460,
    doubleTapMs: 310,
    moveSlopPx: 10,
    edgeGuardPx: 24,
  };
}

export function normalizeGesturePreferences(raw: unknown): GesturePreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GESTURE_PREFERENCES };
  }
  const src = raw as Partial<Record<keyof GesturePreferences, unknown>>;
  const pickBool = (key: keyof GesturePreferences, fallback: boolean): boolean =>
    typeof src[key] === 'boolean' ? (src[key] as boolean) : fallback;

  const swipeLeftRaw = src.swipeLeftMessageAction;
  const swipeLeftMessageAction: SwipeLeftMessageAction =
    swipeLeftRaw === 'react' ||
    swipeLeftRaw === 'reply' ||
    swipeLeftRaw === 'save' ||
    swipeLeftRaw === 'memory' ||
    swipeLeftRaw === 'none'
      ? swipeLeftRaw
      : DEFAULT_GESTURE_PREFERENCES.swipeLeftMessageAction;

  const shakeActionRaw = src.shakeAction;
  const shakeAction: ShakeAction =
    shakeActionRaw === 'new_chat' ||
    shakeActionRaw === 'new_moment' ||
    shakeActionRaw === 'assistant' ||
    shakeActionRaw === 'quick_actions'
      ? shakeActionRaw
      : DEFAULT_GESTURE_PREFERENCES.shakeAction;

  const sensitivityRaw = src.sensitivity;
  const sensitivity: GestureSensitivity =
    sensitivityRaw === 'low' || sensitivityRaw === 'normal' || sensitivityRaw === 'high'
      ? sensitivityRaw
      : DEFAULT_GESTURE_PREFERENCES.sensitivity;

  const quickReactionEmoji =
    typeof src.quickReactionEmoji === 'string' && src.quickReactionEmoji.trim().length > 0 && src.quickReactionEmoji.length <= 8
      ? src.quickReactionEmoji.trim()
      : DEFAULT_GESTURE_PREFERENCES.quickReactionEmoji;

  return {
    enabled: pickBool('enabled', DEFAULT_GESTURE_PREFERENCES.enabled),
    swipeReplyEnabled: pickBool('swipeReplyEnabled', DEFAULT_GESTURE_PREFERENCES.swipeReplyEnabled),
    swipeLeftMessageAction,
    doubleTapMessageEnabled: pickBool('doubleTapMessageEnabled', DEFAULT_GESTURE_PREFERENCES.doubleTapMessageEnabled),
    quickReactionEmoji,
    longPressMessageEnabled: pickBool('longPressMessageEnabled', DEFAULT_GESTURE_PREFERENCES.longPressMessageEnabled),
    conversationSwipeEnabled: pickBool('conversationSwipeEnabled', DEFAULT_GESTURE_PREFERENCES.conversationSwipeEnabled),
    navSwipeEnabled: pickBool('navSwipeEnabled', DEFAULT_GESTURE_PREFERENCES.navSwipeEnabled),
    pullToRefreshEnabled: pickBool('pullToRefreshEnabled', DEFAULT_GESTURE_PREFERENCES.pullToRefreshEnabled),
    swipeDownSearchEnabled: pickBool('swipeDownSearchEnabled', DEFAULT_GESTURE_PREFERENCES.swipeDownSearchEnabled),
    doubleTapNavTopEnabled: pickBool('doubleTapNavTopEnabled', DEFAULT_GESTURE_PREFERENCES.doubleTapNavTopEnabled),
    momentsGesturesEnabled: pickBool('momentsGesturesEnabled', DEFAULT_GESTURE_PREFERENCES.momentsGesturesEnabled),
    shakeEnabled: pickBool('shakeEnabled', DEFAULT_GESTURE_PREFERENCES.shakeEnabled),
    shakeAction,
    gestureReactionsEnabled: pickBool('gestureReactionsEnabled', DEFAULT_GESTURE_PREFERENCES.gestureReactionsEnabled),
    quickCaptureEnabled: pickBool('quickCaptureEnabled', DEFAULT_GESTURE_PREFERENCES.quickCaptureEnabled),
    conversationSwitchEnabled: pickBool('conversationSwitchEnabled', DEFAULT_GESTURE_PREFERENCES.conversationSwitchEnabled),
    focusGestureEnabled: pickBool('focusGestureEnabled', DEFAULT_GESTURE_PREFERENCES.focusGestureEnabled),
    memoryGestureEnabled: pickBool('memoryGestureEnabled', DEFAULT_GESTURE_PREFERENCES.memoryGestureEnabled),
    sensitivity,
    hapticsEnabled: pickBool('hapticsEnabled', DEFAULT_GESTURE_PREFERENCES.hapticsEnabled),
    animationsEnabled: pickBool('animationsEnabled', DEFAULT_GESTURE_PREFERENCES.animationsEnabled),
  };
}

export const SWIPE_LEFT_ACTION_OPTIONS: Array<{ id: SwipeLeftMessageAction; label: string }> = [
  { id: 'react', label: 'Open reactions' },
  { id: 'reply', label: 'Reply to message' },
  { id: 'save', label: 'Save / bookmark' },
  { id: 'memory', label: 'Save to Memory' },
  { id: 'none', label: 'Disabled' },
];

export const SHAKE_ACTION_OPTIONS: Array<{ id: ShakeAction; label: string; description: string }> = [
  { id: 'new_chat', label: 'New conversation', description: 'Open the new direct chat dialog.' },
  { id: 'new_moment', label: 'Create Moment', description: 'Open the Moment creation composer.' },
  { id: 'assistant', label: 'AI Assistant', description: 'Jump straight to your RIVEN Assistant.' },
  { id: 'quick_actions', label: 'Quick actions menu', description: 'Open a compact launcher sheet.' },
];

export const GESTURE_SCROLL_TOP_EVENT = 'riven:gesture-scroll-top';
export const GESTURE_NEW_CHAT_EVENT = 'riven:gesture-new-chat';
export const GESTURE_NEW_MOMENT_EVENT = 'riven:gesture-new-moment';
