import type { FloatingShortcutPreferences, ShortcutId, ShortcutPosition } from '../types/domain';

export const SHORTCUT_STORAGE_KEY = 'riven.shortcuts.prefs_v1';
export const SHORTCUT_START_VOICE_EVENT = 'riven:start-voice-recording';
export const SHORTCUT_OPEN_SEARCH_EVENT = 'riven:open-quick-jump';
export const SHORTCUT_PREFS_UPDATED_EVENT = 'riven:shortcut-prefs-updated';

export const ALL_SHORTCUT_IDS: readonly ShortcutId[] = [
  'new_chat',
  'assistant',
  'new_moment',
  'search',
  'voice_note',
] as const;

export const ALL_SHORTCUT_POSITIONS: readonly ShortcutPosition[] = [
  'bottom-right',
  'bottom-left',
  'mid-right',
  'mid-left',
] as const;

export const SHORTCUT_META: Record<
  ShortcutId,
  { id: ShortcutId; label: string; description: string }
> = {
  new_chat: {
    id: 'new_chat',
    label: 'New conversation',
    description: 'Start a direct or group chat.',
  },
  assistant: {
    id: 'assistant',
    label: 'AI Assistant',
    description: 'Open RIVEN Intelligence assistant.',
  },
  new_moment: {
    id: 'new_moment',
    label: 'Create Moment',
    description: 'Post a temporary 24-hour update.',
  },
  search: {
    id: 'search',
    label: 'Search',
    description: 'Jump to chats, people, or communities.',
  },
  voice_note: {
    id: 'voice_note',
    label: 'Voice recording',
    description: 'Start recording a voice message.',
  },
};

export const SHORTCUT_POSITION_LABELS: Record<ShortcutPosition, string> = {
  'bottom-right': 'Bottom right',
  'bottom-left': 'Bottom left',
  'mid-right': 'Side right',
  'mid-left': 'Side left',
};

export const DEFAULT_FLOATING_SHORTCUT_PREFERENCES: FloatingShortcutPreferences = {
  enabled: true,
  position: 'bottom-right',
  visible: ['new_chat', 'assistant', 'new_moment', 'search', 'voice_note'],
  order: ['new_chat', 'assistant', 'new_moment', 'search', 'voice_note'],
};

const VALID_ID_SET = new Set<string>(ALL_SHORTCUT_IDS);
const VALID_POS_SET = new Set<string>(ALL_SHORTCUT_POSITIONS);

export function normalizeShortcutPreferences(
  input: unknown
): FloatingShortcutPreferences {
  if (!input || typeof input !== 'object') {
    return {
      ...DEFAULT_FLOATING_SHORTCUT_PREFERENCES,
      visible: [...DEFAULT_FLOATING_SHORTCUT_PREFERENCES.visible],
      order: [...DEFAULT_FLOATING_SHORTCUT_PREFERENCES.order],
    };
  }
  const raw = input as Partial<FloatingShortcutPreferences>;
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : true;
  const position: ShortcutPosition =
    typeof raw.position === 'string' && VALID_POS_SET.has(raw.position)
      ? (raw.position as ShortcutPosition)
      : 'bottom-right';

  const seenOrder = new Set<ShortcutId>();
  const order: ShortcutId[] = [];
  if (Array.isArray(raw.order)) {
    for (const item of raw.order) {
      if (typeof item === 'string' && VALID_ID_SET.has(item)) {
        const id = item as ShortcutId;
        if (!seenOrder.has(id)) {
          seenOrder.add(id);
          order.push(id);
        }
      }
    }
  }
  for (const fallbackId of ALL_SHORTCUT_IDS) {
    if (!seenOrder.has(fallbackId)) {
      order.push(fallbackId);
    }
  }

  const visibleSet = new Set<ShortcutId>();
  if (Array.isArray(raw.visible)) {
    for (const item of raw.visible) {
      if (typeof item === 'string' && VALID_ID_SET.has(item)) {
        visibleSet.add(item as ShortcutId);
      }
    }
  } else {
    for (const id of DEFAULT_FLOATING_SHORTCUT_PREFERENCES.visible) {
      visibleSet.add(id);
    }
  }

  const visible = order.filter((id) => visibleSet.has(id));
  return { enabled, position, visible, order };
}

export function readLocalShortcutPreferences(): FloatingShortcutPreferences {
  if (typeof window === 'undefined') {
    return normalizeShortcutPreferences(null);
  }
  try {
    const raw = window.localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return normalizeShortcutPreferences(null);
    return normalizeShortcutPreferences(JSON.parse(raw));
  } catch {
    return normalizeShortcutPreferences(null);
  }
}

export function writeLocalShortcutPreferences(
  prefs: FloatingShortcutPreferences
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(
      new CustomEvent(SHORTCUT_PREFS_UPDATED_EVENT, { detail: prefs })
    );
  } catch {
    // Ignore storage quota errors
  }
}
