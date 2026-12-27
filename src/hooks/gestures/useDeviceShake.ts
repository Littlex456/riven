import { useEffect, useRef } from 'react';

export type MotionPermissionState = 'unsupported' | 'prompt' | 'granted' | 'denied';

interface DeviceMotionEventWithPermission extends EventTarget {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function getMotionPermissionSupport(): MotionPermissionState {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return 'unsupported';
  }
  const DME = window.DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
  if (typeof DME.requestPermission === 'function') {
    return 'prompt';
  }
  return 'granted';
}

export async function requestDeviceMotionPermission(): Promise<MotionPermissionState> {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return 'unsupported';
  }
  const DME = window.DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
  if (typeof DME.requestPermission !== 'function') {
    return 'granted';
  }
  try {
    const result = await DME.requestPermission();
    return result === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export interface UseDeviceShakeOptions {
  enabled: boolean;
  thresholdDelta?: number;
  cooldownMs?: number;
  onShake: () => void;
}

export function useDeviceShake({
  enabled,
  thresholdDelta = 18,
  cooldownMs = 2500,
  onShake,
}: UseDeviceShakeOptions) {
  const onShakeRef = useRef(onShake);
  onShakeRef.current = onShake;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      return;
    }

    let lastX: number | null = null;
    let lastY: number | null = null;
    let lastZ: number | null = null;
    let lastSpikeAt = 0;
    let spikeCount = 0;
    let lastTriggerAt = 0;
    let pageVisible = document.visibilityState === 'visible';

    const handleVisibility = () => {
      pageVisible = document.visibilityState === 'visible';
      lastX = null;
      lastY = null;
      lastZ = null;
      spikeCount = 0;
    };

    const handleMotion = (event: DeviceMotionEvent) => {
      if (!pageVisible) return;
      const acc = event.accelerationIncludingGravity ?? event.acceleration;
      if (!acc || acc.x === null || acc.y === null || acc.z === null) return;

      const x = acc.x;
      const y = acc.y;
      const z = acc.z;

      if (lastX === null || lastY === null || lastZ === null) {
        lastX = x;
        lastY = y;
        lastZ = z;
        return;
      }

      const delta = Math.abs(x - lastX) + Math.abs(y - lastY) + Math.abs(z - lastZ);
      lastX = x;
      lastY = y;
      lastZ = z;

      const now = Date.now();
      if (now - lastTriggerAt < cooldownMs) return;

      if (delta >= thresholdDelta) {
        if (now - lastSpikeAt <= 700) {
          spikeCount += 1;
        } else {
          spikeCount = 1;
        }
        lastSpikeAt = now;

        // Require two deliberate spikes within 700ms to prevent accidental triggers
        if (spikeCount >= 2) {
          spikeCount = 0;
          lastTriggerAt = now;
          onShakeRef.current();
        }
      } else if (now - lastSpikeAt > 900) {
        spikeCount = 0;
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('devicemotion', handleMotion, { passive: true });
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [cooldownMs, enabled, thresholdDelta]);
}
