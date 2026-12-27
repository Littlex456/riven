import { useEffect, useRef, useState } from 'react';

export interface OnlineStatusState {
  isOnline: boolean;
  justReconnected: boolean;
  lastOfflineAt: number | null;
}

export function useOnlineStatus(): OnlineStatusState {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);
  const [lastOfflineAt, setLastOfflineAt] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setJustReconnected(false);
        timerRef.current = null;
      }, 4500);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setJustReconnected(false);
      setLastOfflineAt(Date.now());
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return { isOnline, justReconnected, lastOfflineAt };
}
