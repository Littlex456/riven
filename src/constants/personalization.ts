import type { AccentColorId, LabelColorId, NotificationPreviewMode } from '../types/domain';

export interface AccentColorDefinition {
  id: AccentColorId;
  label: string;
  lightHex: string;
  darkHex: string;
  description: string;
}

export const ACCENT_COLORS: readonly AccentColorDefinition[] = [
  {
    id: 'spruce',
    label: 'Spruce Teal',
    lightHex: '#0f6b5c',
    darkHex: '#34c79b',
    description: 'Signature RIVEN balance and calm contrast',
  },
  {
    id: 'ocean',
    label: 'Deep Ocean',
    lightHex: '#0b5d85',
    darkHex: '#38bdf8',
    description: 'Crisp maritime blue tuned for readability',
  },
  {
    id: 'indigo',
    label: 'Slate Indigo',
    lightHex: '#3f47b8',
    darkHex: '#818cf8',
    description: 'Focused editorial indigo for long threads',
  },
  {
    id: 'amber',
    label: 'Warm Ochre',
    lightHex: '#9a4d09',
    darkHex: '#f59e0b',
    description: 'Grounded amber contrast with accessible ink',
  },
  {
    id: 'rose',
    label: 'Clay Rose',
    lightHex: '#9f2a4d',
    darkHex: '#fb7185',
    description: 'Subtle rose accent with high legibility',
  },
] as const;

export const LABEL_COLORS: ReadonlyArray<{
  id: LabelColorId;
  label: string;
  dotClass: string;
  chipClass: string;
}> = [
  {
    id: 'teal',
    label: 'Teal',
    dotClass: 'bg-teal-600 dark:bg-teal-400',
    chipClass: 'border-teal-600/30 bg-teal-50 text-teal-800 dark:border-teal-400/30 dark:bg-teal-950/60 dark:text-teal-200',
  },
  {
    id: 'blue',
    label: 'Blue',
    dotClass: 'bg-sky-600 dark:bg-sky-400',
    chipClass: 'border-sky-600/30 bg-sky-50 text-sky-800 dark:border-sky-400/30 dark:bg-sky-950/60 dark:text-sky-200',
  },
  {
    id: 'violet',
    label: 'Violet',
    dotClass: 'bg-indigo-600 dark:bg-indigo-400',
    chipClass: 'border-indigo-600/30 bg-indigo-50 text-indigo-800 dark:border-indigo-400/30 dark:bg-indigo-950/60 dark:text-indigo-200',
  },
  {
    id: 'amber',
    label: 'Amber',
    dotClass: 'bg-amber-600 dark:bg-amber-400',
    chipClass: 'border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/60 dark:text-amber-200',
  },
  {
    id: 'rose',
    label: 'Rose',
    dotClass: 'bg-rose-600 dark:bg-rose-400',
    chipClass: 'border-rose-600/30 bg-rose-50 text-rose-800 dark:border-rose-400/30 dark:bg-rose-950/60 dark:text-rose-200',
  },
  {
    id: 'slate',
    label: 'Slate',
    dotClass: 'bg-slate-600 dark:bg-slate-400',
    chipClass: 'border-slate-500/30 bg-slate-100 text-slate-800 dark:border-slate-400/30 dark:bg-slate-900 dark:text-slate-200',
  },
] as const;

export const DEFAULT_CHAT_FOLDERS = [
  { id: 'all', label: 'All' },
  { id: 'personal', label: 'Personal' },
  { id: 'work', label: 'Work' },
  { id: 'groups', label: 'Groups' },
  { id: 'unread', label: 'Unread' },
  { id: 'archived', label: 'Archived' },
] as const;

export type DefaultFolderId = (typeof DEFAULT_CHAT_FOLDERS)[number]['id'];

export const PREVIEW_MODE_OPTIONS: ReadonlyArray<{
  id: NotificationPreviewMode;
  label: string;
  description: string;
}> = [
  {
    id: 'full',
    label: 'Full message content',
    description: 'Show sender name and message snippet.',
  },
  {
    id: 'sender',
    label: 'Sender only',
    description: 'Show who reached out without revealing message text.',
  },
  {
    id: 'generic',
    label: 'Generic alert',
    description: 'Show "New activity in RIVEN" with zero private details.',
  },
] as const;

export function isValidAccentColor(val: unknown): val is AccentColorId {
  return ACCENT_COLORS.some((item) => item.id === val);
}

export function getLabelColorMeta(color: LabelColorId) {
  return LABEL_COLORS.find((item) => item.id === color) ?? LABEL_COLORS[0];
}
