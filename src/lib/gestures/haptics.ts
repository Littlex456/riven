export type HapticStyle = 'light' | 'medium' | 'success' | 'warning';

const PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 12,
  medium: 22,
  success: [14, 30, 18],
  warning: [24, 35, 24],
};

export function triggerHaptic(style: HapticStyle, enabled = true): void {
  if (!enabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERNS[style]);
  } catch {
    // Gracefully ignore blocked or unsupported vibration calls
  }
}

export function isHapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}
