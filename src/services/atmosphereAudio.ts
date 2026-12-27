import type { IncomingSoundId, SentSoundId } from '../types/atmosphere';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = 'sine',
  delaySec = 0
): void {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playIncomingAtmosphereSound(sound: IncomingSoundId): void {
  if (sound === 'none') return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (sound) {
      case 'chime':
        playTone(ctx, 587.33, 587.33, 0.24, 0.07, 'sine', 0);
        playTone(ctx, 880, 880, 0.34, 0.055, 'sine', 0.09);
        break;
      case 'pop':
        playTone(ctx, 320, 620, 0.11, 0.08, 'triangle', 0);
        break;
      case 'pulse':
        playTone(ctx, 440, 466, 0.16, 0.06, 'sine', 0);
        playTone(ctx, 523.25, 523.25, 0.18, 0.05, 'sine', 0.11);
        break;
      case 'soft':
      default:
        playTone(ctx, 523.25, 659.25, 0.22, 0.05, 'sine', 0);
        break;
    }
  } catch {
    // Audio playback may be restricted by browser policy
  }
}

export function playSentAtmosphereSound(sound: SentSoundId): void {
  if (sound === 'none') return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (sound) {
      case 'pop':
        playTone(ctx, 260, 480, 0.09, 0.06, 'triangle', 0);
        break;
      case 'soft':
        playTone(ctx, 392, 493.88, 0.14, 0.045, 'sine', 0);
        break;
      case 'tick':
      default:
        playTone(ctx, 640, 420, 0.065, 0.04, 'sine', 0);
        break;
    }
  } catch {
    // Audio playback may be restricted by browser policy
  }
}
