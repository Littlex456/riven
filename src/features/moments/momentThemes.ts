import type { MomentTextThemeId } from '../../types/domain';

export interface MomentTextThemeConfig {
  id: MomentTextThemeId;
  label: string;
  backgroundClass: string;
  swatchClass: string;
  textClass: string;
  mutedTextClass: string;
}

export const MOMENT_TEXT_THEMES: MomentTextThemeConfig[] = [
  {
    id: 'slate-ink',
    label: 'Slate',
    backgroundClass: 'bg-gradient-to-br from-slate-800 via-slate-900 to-zinc-950',
    swatchClass: 'bg-slate-800',
    textClass: 'text-white',
    mutedTextClass: 'text-slate-300',
  },
  {
    id: 'forest-mist',
    label: 'Forest',
    backgroundClass: 'bg-gradient-to-br from-emerald-800 via-teal-900 to-slate-950',
    swatchClass: 'bg-emerald-800',
    textClass: 'text-white',
    mutedTextClass: 'text-emerald-100/80',
  },
  {
    id: 'midnight-indigo',
    label: 'Indigo',
    backgroundClass: 'bg-gradient-to-br from-indigo-800 via-slate-900 to-blue-950',
    swatchClass: 'bg-indigo-800',
    textClass: 'text-white',
    mutedTextClass: 'text-indigo-100/80',
  },
  {
    id: 'warm-sand',
    label: 'Sand',
    backgroundClass: 'bg-gradient-to-br from-amber-100 via-stone-100 to-orange-100',
    swatchClass: 'bg-amber-200',
    textClass: 'text-stone-900',
    mutedTextClass: 'text-stone-600',
  },
  {
    id: 'ember-dusk',
    label: 'Ember',
    backgroundClass: 'bg-gradient-to-br from-rose-800 via-stone-900 to-amber-950',
    swatchClass: 'bg-rose-800',
    textClass: 'text-white',
    mutedTextClass: 'text-rose-100/80',
  },
  {
    id: 'ocean-slate',
    label: 'Ocean',
    backgroundClass: 'bg-gradient-to-br from-sky-800 via-cyan-900 to-slate-950',
    swatchClass: 'bg-sky-800',
    textClass: 'text-white',
    mutedTextClass: 'text-sky-100/80',
  },
];

export function getMomentTextTheme(id: string | undefined): MomentTextThemeConfig {
  return MOMENT_TEXT_THEMES.find((t) => t.id === id) ?? MOMENT_TEXT_THEMES[0];
}
