import { useEffect } from 'react';

/** A dark screen stops the position. The browser may refuse, for example with a low battery, and then nothing else changes. */
export function useAwakeScreen(isNeeded: boolean) {
  useEffect(() => {
    if (!isNeeded || !('wakeLock' in navigator)) return undefined;
    let lock: WakeLockSentinel | undefined;
    let isGone = false;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const given = await navigator.wakeLock.request('screen');
        if (isGone) void given.release();
        else lock = given;
      } catch {
        // The page says that the screen must stay on.
      }
    };
    void ask();
    const onVisible = () => void ask(); // the browser drops the lock when the page is hidden
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isGone = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [isNeeded]);
}
