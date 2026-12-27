import { useCallback, useEffect, useState } from 'react';

interface SharedSwState {
  registration: ServiceWorkerRegistration | null;
  updateAvailable: boolean;
  isRegistered: boolean;
  applying: boolean;
}

const listeners = new Set<(state: SharedSwState) => void>();
let initStarted = false;
let shouldReloadOnController = false;
let state: SharedSwState = {
  registration: null,
  updateAvailable: false,
  isRegistered: false,
  applying: false,
};

function notify() {
  for (const fn of listeners) fn(state);
}

function setState(patch: Partial<SharedSwState>) {
  state = { ...state, ...patch };
  notify();
}

function ensureRegistered() {
  if (initStarted) return;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  initStarted = true;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (shouldReloadOnController) {
      shouldReloadOnController = false;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      setState({
        registration: reg,
        isRegistered: true,
        updateAvailable: Boolean(reg.waiting && navigator.serviceWorker.controller),
      });

      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            setState({ updateAvailable: true });
          }
        });
      });

      window.setInterval(() => {
        if (navigator.onLine) {
          void reg.update().catch(() => undefined);
        }
      }, 30 * 60 * 1000);
    })
    .catch(() => {
      setState({ isRegistered: false });
    });
}

export function useServiceWorkerUpdate() {
  const [local, setLocal] = useState<SharedSwState>(state);

  useEffect(() => {
    ensureRegistered();
    listeners.add(setLocal);
    setLocal(state);
    return () => {
      listeners.delete(setLocal);
    };
  }, []);

  const checkForUpdates = useCallback(async () => {
    if (!state.registration || !navigator.onLine) return false;
    try {
      await state.registration.update();
      const hasWaiting = Boolean(state.registration.waiting);
      if (hasWaiting) setState({ updateAvailable: true });
      return hasWaiting;
    } catch {
      return false;
    }
  }, []);

  const applyUpdate = useCallback(() => {
    if (!state.registration?.waiting) {
      window.location.reload();
      return;
    }
    setState({ applying: true });
    shouldReloadOnController = true;
    state.registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }, []);

  const dismissUpdate = useCallback(() => {
    setState({ updateAvailable: false });
  }, []);

  return {
    isRegistered: local.isRegistered,
    updateAvailable: local.updateAvailable,
    applying: local.applying,
    checkForUpdates,
    applyUpdate,
    dismissUpdate,
  };
}
