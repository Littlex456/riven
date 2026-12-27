import type {
  AtmosphereBackgroundDef,
  AtmosphereCategory,
  AtmospherePresetDef,
  ChatAtmosphereConfig,
} from '../types/atmosphere';

export const ATMOSPHERE_CATEGORIES: Array<{
  id: AtmosphereCategory;
  label: string;
}> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'nature', label: 'Nature' },
  { id: 'abstract', label: 'Abstract' },
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'colorful', label: 'Colourful' },
  { id: 'soft', label: 'Soft' },
  { id: 'futuristic', label: 'Futuristic' },
  { id: 'artistic', label: 'Artistic' },
  { id: 'custom', label: 'Custom' },
];

export const DEFAULT_ATMOSPHERE_CONFIG: ChatAtmosphereConfig = {
  presetId: 'classic',
  backgroundId: 'default',
  backgroundCategory: 'minimal',
  backgroundColor: '',
  backgroundImageUrl: '',
  backgroundStoragePath: '',
  backgroundCrop: { x: 50, y: 50, zoom: 1, blur: 0, dim: 0.16 },
  animatedBg: false,
  sentBubbleColor: '',
  receivedBubbleColor: '',
  accentColor: '',
  bubbleShape: 'rounded',
  bubbleBorder: 'subtle',
  bubbleOpacity: 1,
  density: 'comfortable',
  ambientEffect: 'none',
  sounds: {
    enabled: false,
    incoming: 'soft',
    sent: 'tick',
    muteAll: false,
  },
  updatedAt: 0,
};

export const ATMOSPHERE_BACKGROUNDS: AtmosphereBackgroundDef[] = [
  // Minimal
  {
    id: 'min_paper',
    name: 'Pure Paper',
    category: 'minimal',
    description: 'Clean neutral alabaster & slate canvas',
    lightStyle: '#f7f7f5',
    darkStyle: '#0e1110',
    previewBg: 'linear-gradient(135deg, #f7f7f5 0%, #ecece6 100%)',
    pattern: 'none',
  },
  {
    id: 'min_linen',
    name: 'Warm Linen',
    category: 'minimal',
    description: 'Quiet woven paper tone',
    lightStyle: '#f4f1ea',
    darkStyle: '#151412',
    previewBg: 'linear-gradient(135deg, #f4f1ea 0%, #e9e3d7 100%)',
    pattern: 'grain',
  },
  {
    id: 'min_mist',
    name: 'Quiet Slate',
    category: 'minimal',
    description: 'Balanced cool grey surface',
    lightStyle: '#eef1f3',
    darkStyle: '#101417',
    previewBg: 'linear-gradient(135deg, #eef1f3 0%, #dfe5e9 100%)',
    pattern: 'dots',
  },

  // Nature
  {
    id: 'nat_pine',
    name: 'Pine Canopy',
    category: 'nature',
    description: 'Restrained evergreen morning mist',
    lightStyle: 'linear-gradient(160deg, #edf4f0 0%, #dde9e2 55%, #e8f0ec 100%)',
    darkStyle: 'linear-gradient(160deg, #0c1714 0%, #10201c 55%, #0b1412 100%)',
    previewBg: 'linear-gradient(160deg, #1f4d3f 0%, #4e7d6c 100%)',
    pattern: 'waves',
    suggestedAccent: '#0f6b5c',
  },
  {
    id: 'nat_coast',
    name: 'Coastal Fog',
    category: 'nature',
    description: 'Calm ocean-horizon blues',
    lightStyle: 'linear-gradient(165deg, #eef5f8 0%, #dce8ef 60%, #e9f1f4 100%)',
    darkStyle: 'linear-gradient(165deg, #0c151b 0%, #112029 60%, #0d161b 100%)',
    previewBg: 'linear-gradient(165deg, #1c4c63 0%, #638ea3 100%)',
    pattern: 'waves',
    suggestedAccent: '#0b5d85',
  },
  {
    id: 'nat_dune',
    name: 'Desert Dune',
    category: 'nature',
    description: 'Warm earth and sandstone calm',
    lightStyle: 'linear-gradient(160deg, #f7f1e7 0%, #ede1ce 100%)',
    darkStyle: 'linear-gradient(160deg, #181410 0%, #241d16 100%)',
    previewBg: 'linear-gradient(160deg, #8f6b47 0%, #cfb291 100%)',
    pattern: 'grain',
    suggestedAccent: '#9a4d09',
  },

  // Abstract
  {
    id: 'abs_contour',
    name: 'Soft Contour',
    category: 'abstract',
    description: 'Low-contrast organic curves',
    lightStyle: 'radial-gradient(circle at 18% 22%, #e5f1ed 0%, #f5f5f2 55%, #eaeff2 100%)',
    darkStyle: 'radial-gradient(circle at 18% 22%, #132520 0%, #0f1211 55%, #12171d 100%)',
    previewBg: 'radial-gradient(circle at 30% 30%, #34c79b 0%, #12211e 100%)',
    pattern: 'waves',
    animated: true,
  },
  {
    id: 'abs_ribbon',
    name: 'Glass Ribbon',
    category: 'abstract',
    description: 'Subtle layered translucent bands',
    lightStyle: 'linear-gradient(135deg, #eef0f6 0%, #f7f7f5 48%, #e9f2f0 100%)',
    darkStyle: 'linear-gradient(135deg, #121521 0%, #101214 48%, #0f1d1b 100%)',
    previewBg: 'linear-gradient(135deg, #3f47b8 0%, #0f6b5c 100%)',
    pattern: 'orbs',
    animated: true,
  },
  {
    id: 'abs_grid',
    name: 'Studio Grid',
    category: 'abstract',
    description: 'Clean architectural blueprint grid',
    lightStyle: '#f5f6f4',
    darkStyle: '#101312',
    previewBg: 'linear-gradient(135deg, #e7ebe8 0%, #cfd7d2 100%)',
    pattern: 'grid',
  },

  // Dark
  {
    id: 'drk_obsidian',
    name: 'Obsidian Deep',
    category: 'dark',
    description: 'Ultra-calm matte obsidian canvas',
    lightStyle: '#1a1e1d',
    darkStyle: '#0a0d0c',
    previewBg: 'linear-gradient(135deg, #090c0b 0%, #1b2220 100%)',
    pattern: 'none',
    suggestedAccent: '#34c79b',
    suggestedSent: '#195a49',
  },
  {
    id: 'drk_midnight',
    name: 'Midnight Slate',
    category: 'dark',
    description: 'Cool nocturnal slate gradient',
    lightStyle: 'linear-gradient(160deg, #161b26 0%, #0f131b 100%)',
    darkStyle: 'linear-gradient(160deg, #0e1320 0%, #080b12 100%)',
    previewBg: 'linear-gradient(160deg, #11192e 0%, #263452 100%)',
    pattern: 'dots',
    animated: true,
    suggestedAccent: '#6366f1',
    suggestedSent: '#333b87',
  },
  {
    id: 'drk_velvet',
    name: 'Carbon Velvet',
    category: 'dark',
    description: 'Warm charcoal low-glare backdrop',
    lightStyle: 'radial-gradient(circle at 80% 10%, #282328 0%, #151416 70%)',
    darkStyle: 'radial-gradient(circle at 80% 10%, #1f1a1f 0%, #0c0b0d 70%)',
    previewBg: 'radial-gradient(circle at 75% 20%, #3d2c3e 0%, #121014 100%)',
    pattern: 'grain',
    suggestedSent: '#5b3650',
  },

  // Light
  {
    id: 'lgt_alabaster',
    name: 'Alabaster Air',
    category: 'light',
    description: 'Bright airy daylight clarity',
    lightStyle: 'linear-gradient(180deg, #ffffff 0%, #f4f5f2 100%)',
    darkStyle: 'linear-gradient(180deg, #181c1a 0%, #101312 100%)',
    previewBg: 'linear-gradient(180deg, #ffffff 0%, #e7e9e4 100%)',
    pattern: 'none',
  },
  {
    id: 'lgt_cloud',
    name: 'Morning Cloud',
    category: 'light',
    description: 'Soft sky-tinted crisp canvas',
    lightStyle: 'linear-gradient(165deg, #f7fafd 0%, #eaf1f8 100%)',
    darkStyle: 'linear-gradient(165deg, #121820 0%, #0d1218 100%)',
    previewBg: 'linear-gradient(165deg, #f2f7fc 0%, #cde0f2 100%)',
    pattern: 'orbs',
  },
  {
    id: 'lgt_ivory',
    name: 'Ivory Sand',
    category: 'light',
    description: 'Gentle sunlit paper tint',
    lightStyle: 'linear-gradient(155deg, #fcfaf5 0%, #f2ece0 100%)',
    darkStyle: 'linear-gradient(155deg, #191612 0%, #12100d 100%)',
    previewBg: 'linear-gradient(155deg, #fcfaf5 0%, #e4d7c1 100%)',
    pattern: 'grain',
  },

  // Colourful
  {
    id: 'col_aurora',
    name: 'Aurora Drift',
    category: 'colorful',
    description: 'Soft teal, sky, and violet wash',
    lightStyle:
      'radial-gradient(circle at 15% 20%, rgba(52, 199, 155, 0.16), transparent 52%), radial-gradient(circle at 85% 25%, rgba(99, 102, 241, 0.14), transparent 50%), #f5f7f6',
    darkStyle:
      'radial-gradient(circle at 15% 20%, rgba(52, 199, 155, 0.18), transparent 52%), radial-gradient(circle at 85% 25%, rgba(99, 102, 241, 0.16), transparent 50%), #0c1012',
    previewBg: 'linear-gradient(135deg, #0f6b5c 0%, #3f47b8 55%, #7c3aed 100%)',
    pattern: 'orbs',
    animated: true,
    suggestedAccent: '#0f6b5c',
  },
  {
    id: 'col_dusk',
    name: 'Dusk Horizon',
    category: 'colorful',
    description: 'Restrained amber and plum twilight',
    lightStyle:
      'linear-gradient(160deg, #faf1e8 0%, #f2e8f0 52%, #e9edf5 100%)',
    darkStyle:
      'linear-gradient(160deg, #211715 0%, #1e1521 52%, #131823 100%)',
    previewBg: 'linear-gradient(135deg, #c26a3b 0%, #7f436e 60%, #2d3e6e 100%)',
    pattern: 'waves',
    animated: true,
    suggestedAccent: '#9f2a4d',
  },
  {
    id: 'col_spruce',
    name: 'Spruce Dawn',
    category: 'colorful',
    description: 'Signature teal paired with morning gold',
    lightStyle:
      'radial-gradient(circle at 80% 80%, rgba(245, 158, 11, 0.11), transparent 45%), linear-gradient(145deg, #e7f3ef 0%, #f5f6f3 100%)',
    darkStyle:
      'radial-gradient(circle at 80% 80%, rgba(245, 158, 11, 0.1), transparent 45%), linear-gradient(145deg, #0d211b 0%, #0d1110 100%)',
    previewBg: 'linear-gradient(135deg, #0f6b5c 0%, #d97706 100%)',
    pattern: 'dots',
    suggestedAccent: '#0f6b5c',
  },

  // Soft
  {
    id: 'sft_blush',
    name: 'Blush Silk',
    category: 'soft',
    description: 'Subtle muted rose ambience',
    lightStyle: 'linear-gradient(155deg, #faf2f4 0%, #f2e6ea 100%)',
    darkStyle: 'linear-gradient(155deg, #1d1418 0%, #140f12 100%)',
    previewBg: 'linear-gradient(155deg, #f6dfe6 0%, #d6a4b5 100%)',
    pattern: 'none',
    suggestedAccent: '#9f2a4d',
  },
  {
    id: 'sft_lavender',
    name: 'Lavender Haze',
    category: 'soft',
    description: 'Quiet pastel indigo fog',
    lightStyle: 'linear-gradient(155deg, #f3f2fb 0%, #e7e5f5 100%)',
    darkStyle: 'linear-gradient(155deg, #151422 0%, #0f0e17 100%)',
    previewBg: 'linear-gradient(155deg, #dcd9f7 0%, #9b95d6 100%)',
    pattern: 'orbs',
    suggestedAccent: '#3f47b8',
  },
  {
    id: 'sft_sage',
    name: 'Sage Whisper',
    category: 'soft',
    description: 'Soft botanical neutral wash',
    lightStyle: 'linear-gradient(155deg, #eff5f1 0%, #e2ece6 100%)',
    darkStyle: 'linear-gradient(155deg, #111915 0%, #0c120f 100%)',
    previewBg: 'linear-gradient(155deg, #dcebe2 0%, #8eb09d 100%)',
    pattern: 'dots',
  },

  // Futuristic
  {
    id: 'fut_mesh',
    name: 'Cyber Mesh',
    category: 'futuristic',
    description: 'Subtle geometric lattice on deep slate',
    lightStyle: 'linear-gradient(160deg, #ebf2f4 0%, #e1eaef 100%)',
    darkStyle: 'linear-gradient(160deg, #0a1216 0%, #0d171d 100%)',
    previewBg: 'linear-gradient(160deg, #0b1f29 0%, #155c6e 100%)',
    pattern: 'grid',
    animated: true,
    suggestedAccent: '#0b5d85',
  },
  {
    id: 'fut_orbit',
    name: 'Orbit Horizon',
    category: 'futuristic',
    description: 'Minimal planetary glow arc',
    lightStyle: 'radial-gradient(circle at 50% 100%, rgba(14, 165, 233, 0.14), transparent 55%), #f2f5f7',
    darkStyle: 'radial-gradient(circle at 50% 100%, rgba(56, 189, 248, 0.16), transparent 55%), #090d12',
    previewBg: 'radial-gradient(circle at 50% 100%, #38bdf8 0%, #0b1120 75%)',
    pattern: 'none',
    animated: true,
    suggestedAccent: '#0b5d85',
  },

  // Artistic
  {
    id: 'art_terracotta',
    name: 'Terracotta Fresco',
    category: 'artistic',
    description: 'Textured clay and warm limewash',
    lightStyle: 'linear-gradient(150deg, #f8efe8 0%, #eedfd3 100%)',
    darkStyle: 'linear-gradient(150deg, #1d1512 0%, #15100e 100%)',
    previewBg: 'linear-gradient(150deg, #b86b4c 0%, #e3bfa8 100%)',
    pattern: 'grain',
    suggestedAccent: '#9a4d09',
  },
  {
    id: 'art_charcoal',
    name: 'Charcoal Grain',
    category: 'artistic',
    description: 'Fine editorial stipple paper',
    lightStyle: 'linear-gradient(160deg, #ecebe7 0%, #e0ded8 100%)',
    darkStyle: 'linear-gradient(160deg, #171716 0%, #111110 100%)',
    previewBg: 'linear-gradient(160deg, #4b4a45 0%, #201f1d 100%)',
    pattern: 'grain',
  },
];

export const ATMOSPHERE_PRESETS: AtmospherePresetDef[] = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'Familiar RIVEN layout with minimal effects.',
    badge: 'Default',
    config: {
      presetId: 'classic',
      backgroundId: 'default',
      backgroundCategory: 'minimal',
      animatedBg: false,
      sentBubbleColor: '',
      receivedBubbleColor: '',
      accentColor: '',
      bubbleShape: 'rounded',
      bubbleBorder: 'subtle',
      bubbleOpacity: 1,
      density: 'comfortable',
      ambientEffect: 'none',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Dark calm backdrop, cool restrained accent, subtle drift.',
    config: {
      presetId: 'midnight',
      backgroundId: 'drk_midnight',
      backgroundCategory: 'dark',
      animatedBg: true,
      sentBubbleColor: '#2d3774',
      receivedBubbleColor: '#161c28',
      accentColor: '#6366f1',
      bubbleShape: 'soft',
      bubbleBorder: 'subtle',
      bubbleOpacity: 0.94,
      density: 'comfortable',
      ambientEffect: 'drift',
    },
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'Clean neutral paper canvas, simple bubbles, no effects.',
    config: {
      presetId: 'minimal',
      backgroundId: 'min_paper',
      backgroundCategory: 'minimal',
      animatedBg: false,
      sentBubbleColor: '',
      receivedBubbleColor: '',
      accentColor: '',
      bubbleShape: 'sharp',
      bubbleBorder: 'subtle',
      bubbleOpacity: 1,
      density: 'compact',
      ambientEffect: 'none',
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Soft atmospheric transitions with gentle light movement.',
    config: {
      presetId: 'aurora',
      backgroundId: 'col_aurora',
      backgroundCategory: 'colorful',
      animatedBg: true,
      sentBubbleColor: '#0f6b5c',
      receivedBubbleColor: '',
      accentColor: '#0f6b5c',
      bubbleShape: 'soft',
      bubbleBorder: 'none',
      bubbleOpacity: 0.9,
      density: 'spacious',
      ambientEffect: 'light_sweep',
    },
  },
  {
    id: 'studio',
    name: 'Studio',
    description: 'Modern creative grid with crisp contrast and restrained accents.',
    config: {
      presetId: 'studio',
      backgroundId: 'abs_grid',
      backgroundCategory: 'abstract',
      animatedBg: false,
      sentBubbleColor: '#1c3b35',
      receivedBubbleColor: '',
      accentColor: '#0f6b5c',
      bubbleShape: 'rounded',
      bubbleBorder: 'solid',
      bubbleOpacity: 0.98,
      density: 'comfortable',
      ambientEffect: 'depth',
    },
  },
];

export const BUBBLE_COLOR_SWATCHES = [
  { label: 'Default', hex: '' },
  { label: 'Spruce', hex: '#0f6b5c' },
  { label: 'Ocean', hex: '#0b5d85' },
  { label: 'Indigo', hex: '#3f47b8' },
  { label: 'Midnight', hex: '#2d3774' },
  { label: 'Plum', hex: '#6e3457' },
  { label: 'Amber', hex: '#9a4d09' },
  { label: 'Rose', hex: '#9f2a4d' },
  { label: 'Forest', hex: '#1f543d' },
  { label: 'Slate', hex: '#334155' },
];

export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function getBackgroundById(id: string): AtmosphereBackgroundDef | undefined {
  return ATMOSPHERE_BACKGROUNDS.find((b) => b.id === id);
}

/**
 * Returns a high-contrast text color (#ffffff or #111513) for any 6-digit hex background
 * using WCAG 2.1 relative luminance so message bubbles never lose legibility.
 */
export function getAccessibleInkColor(hex: string, fallback: string): string {
  if (!HEX_COLOR_REGEX.test(hex)) return fallback;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.42 ? '#111513' : '#f8faf9';
}

export function hexToRgba(hex: string, opacity: number): string {
  if (!HEX_COLOR_REGEX.test(hex)) return hex;
  const clamped = Math.min(1, Math.max(0.72, opacity));
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(2)})`;
}

export function sanitizeAtmosphereConfig(
  raw: Partial<ChatAtmosphereConfig> | null | undefined,
  options?: { stripPrivateMedia?: boolean }
): ChatAtmosphereConfig {
  const base: ChatAtmosphereConfig = {
    ...DEFAULT_ATMOSPHERE_CONFIG,
    backgroundCrop: { ...DEFAULT_ATMOSPHERE_CONFIG.backgroundCrop },
    sounds: { ...DEFAULT_ATMOSPHERE_CONFIG.sounds },
  };
  if (!raw || typeof raw !== 'object') return base;

  const safeColor = (v: unknown) =>
    typeof v === 'string' && HEX_COLOR_REGEX.test(v.trim()) ? v.trim().toLowerCase() : '';

  const validCategories = new Set(ATMOSPHERE_CATEGORIES.map((c) => c.id));
  const validShapes = new Set(['rounded', 'soft', 'sharp', 'pill']);
  const validBorders = new Set(['subtle', 'solid', 'none']);
  const validDensities = new Set(['compact', 'comfortable', 'spacious']);
  const validEffects = new Set(['none', 'particles', 'drift', 'light_sweep', 'depth']);
  const validIncoming = new Set(['none', 'chime', 'pop', 'soft', 'pulse']);
  const validSent = new Set(['none', 'tick', 'soft', 'pop']);

  const bgId =
    typeof raw.backgroundId === 'string' && raw.backgroundId.length <= 64
      ? raw.backgroundId
      : 'default';

  const stripMedia = Boolean(options?.stripPrivateMedia);
  const rawImg =
    !stripMedia && typeof raw.backgroundImageUrl === 'string' && /^https:\/\//.test(raw.backgroundImageUrl)
      ? raw.backgroundImageUrl.slice(0, 1200)
      : '';
  const rawPath =
    !stripMedia && typeof raw.backgroundStoragePath === 'string' && raw.backgroundStoragePath.length <= 320
      ? raw.backgroundStoragePath
      : '';

  const crop = raw.backgroundCrop;
  const num = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

  return {
    presetId: typeof raw.presetId === 'string' && raw.presetId.length <= 64 ? raw.presetId : null,
    backgroundId: stripMedia && bgId === 'custom_upload' ? 'default' : bgId,
    backgroundCategory:
      typeof raw.backgroundCategory === 'string' && validCategories.has(raw.backgroundCategory as AtmosphereCategory)
        ? (raw.backgroundCategory as AtmosphereCategory)
        : 'minimal',
    backgroundColor: safeColor(raw.backgroundColor),
    backgroundImageUrl: rawImg,
    backgroundStoragePath: rawPath,
    backgroundCrop: {
      x: num(crop?.x, 0, 100, 50),
      y: num(crop?.y, 0, 100, 50),
      zoom: num(crop?.zoom, 1, 2.5, 1),
      blur: num(crop?.blur, 0, 16, 0),
      dim: num(crop?.dim, 0, 0.65, 0.16),
    },
    animatedBg: Boolean(raw.animatedBg),
    sentBubbleColor: safeColor(raw.sentBubbleColor),
    receivedBubbleColor: safeColor(raw.receivedBubbleColor),
    accentColor: safeColor(raw.accentColor),
    bubbleShape:
      typeof raw.bubbleShape === 'string' && validShapes.has(raw.bubbleShape)
        ? (raw.bubbleShape as ChatAtmosphereConfig['bubbleShape'])
        : 'rounded',
    bubbleBorder:
      typeof raw.bubbleBorder === 'string' && validBorders.has(raw.bubbleBorder)
        ? (raw.bubbleBorder as ChatAtmosphereConfig['bubbleBorder'])
        : 'subtle',
    bubbleOpacity: num(raw.bubbleOpacity, 0.72, 1, 1),
    density:
      typeof raw.density === 'string' && validDensities.has(raw.density)
        ? (raw.density as ChatAtmosphereConfig['density'])
        : 'comfortable',
    ambientEffect:
      typeof raw.ambientEffect === 'string' && validEffects.has(raw.ambientEffect)
        ? (raw.ambientEffect as ChatAtmosphereConfig['ambientEffect'])
        : 'none',
    sounds: {
      enabled: Boolean(raw.sounds?.enabled),
      incoming:
        typeof raw.sounds?.incoming === 'string' && validIncoming.has(raw.sounds.incoming)
          ? (raw.sounds.incoming as ChatAtmosphereConfig['sounds']['incoming'])
          : 'soft',
      sent:
        typeof raw.sounds?.sent === 'string' && validSent.has(raw.sounds.sent)
          ? (raw.sounds.sent as ChatAtmosphereConfig['sounds']['sent'])
          : 'tick',
      muteAll: Boolean(raw.sounds?.muteAll),
    },
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
  };
}
