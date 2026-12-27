export type AtmosphereCategory =
  | 'minimal'
  | 'nature'
  | 'abstract'
  | 'dark'
  | 'light'
  | 'colorful'
  | 'soft'
  | 'futuristic'
  | 'artistic'
  | 'custom';

export type BubbleShape = 'rounded' | 'soft' | 'sharp' | 'pill';
export type BubbleBorderStyle = 'subtle' | 'solid' | 'none';
export type ChatDensity = 'compact' | 'comfortable' | 'spacious';
export type AmbientEffect = 'none' | 'particles' | 'drift' | 'light_sweep' | 'depth';
export type IncomingSoundId = 'none' | 'chime' | 'pop' | 'soft' | 'pulse';
export type SentSoundId = 'none' | 'tick' | 'soft' | 'pop';

export interface BackgroundCropConfig {
  x: number; // 0..100 percentage focal point
  y: number; // 0..100 percentage focal point
  zoom: number; // 1..2.5 scale
  blur: number; // 0..16 px
  dim: number; // 0..0.65 contrast scrim opacity
}

export interface AtmosphereSoundConfig {
  enabled: boolean;
  incoming: IncomingSoundId;
  sent: SentSoundId;
  muteAll: boolean;
}

export interface ChatAtmosphereConfig {
  presetId: string | null;
  backgroundId: string; // built-in library ID, 'default', or 'custom_upload'
  backgroundCategory: AtmosphereCategory;
  backgroundColor: string; // '' means inherit theme default
  backgroundImageUrl: string; // private owner URL; NEVER included in shared configs
  backgroundStoragePath: string; // private storage path; NEVER included in shared configs
  backgroundCrop: BackgroundCropConfig;
  animatedBg: boolean;
  sentBubbleColor: string; // '' means inherit accent
  receivedBubbleColor: string; // '' means inherit surface
  accentColor: string; // '' means inherit RIVEN accent
  bubbleShape: BubbleShape;
  bubbleBorder: BubbleBorderStyle;
  bubbleOpacity: number; // clamped 0.72..1.0 for readability
  density: ChatDensity;
  ambientEffect: AmbientEffect;
  sounds: AtmosphereSoundConfig;
  updatedAt: number;
}

export interface AtmosphereBackgroundDef {
  id: string;
  name: string;
  category: Exclude<AtmosphereCategory, 'custom'>;
  description: string;
  lightStyle: string;
  darkStyle: string;
  previewBg: string;
  pattern?: 'dots' | 'grid' | 'waves' | 'grain' | 'orbs' | 'none';
  animated?: boolean;
  suggestedAccent?: string;
  suggestedSent?: string;
}

export interface AtmospherePresetDef {
  id: string;
  name: string;
  description: string;
  badge?: string;
  config: Partial<ChatAtmosphereConfig>;
}

export interface SavedAtmospherePreset {
  id: string;
  name: string;
  config: ChatAtmosphereConfig;
  createdAt: number;
}

export interface UploadedAtmosphereBg {
  id: string;
  fileName: string;
  storagePath: string;
  downloadUrl: string;
  sizeBytes: number;
  createdAt: number;
}

export interface SharedAtmosphereRecord {
  shareId: string;
  name: string;
  config: Omit<ChatAtmosphereConfig, 'backgroundImageUrl' | 'backgroundStoragePath'>;
  createdAt: number;
}

export interface AtmosphereStoreDoc {
  kind: 'default' | 'conversation' | 'preset' | 'background' | 'prefs';
  id: string;
  conversationId?: string;
  name?: string;
  config?: ChatAtmosphereConfig;
  background?: UploadedAtmosphereBg;
  globalPrefs?: {
    reduceAnimations: boolean;
    muteAllSounds: boolean;
  };
  updatedAt: number;
}
