import { useEffect, useState } from 'react';
import { toApiError, type ApiError } from '../services/apiClient';
import { findPosition } from '../services/position';
import { sendPositions } from '../services/rider.service';
import type { SentPoint } from '../types/rider';

const MAX_WAITING = 50;

/**
 * Sends the rider's position while online: often during a delivery, and seldom otherwise. Offline, nothing is read or sent.
 * What could not be sent without a connection goes along the next time.
 */
export function useSharePosition({ isOnline, isDelivering, onRefused }: { isOnline: boolean; isDelivering: boolean; onRefused: () => void }) {
  const [sentAt, setSentAt] = useState<string>();
  const [problem, setProblem] = useState<ApiError>();

  useEffect(() => {
    if (!isOnline) {
      setSentAt(undefined);
      setProblem(undefined);
      return undefined;
    }
    let isGone = false;
    let isBusy = false;
    let waiting: SentPoint[] = [];
    const share = async () => {
      if (isBusy || document.hidden) return;
      isBusy = true;
      try {
        waiting = [...waiting, await findPosition({ isPrecise: isDelivering, maximumAge: isDelivering ? 0 : 10_000 })].slice(-MAX_WAITING);
        if (isGone) return;
        await sendPositions(waiting);
        waiting = [];
        if (isGone) return;
        setSentAt(new Date().toISOString());
        setProblem(undefined);
      } catch (reason) {
        if (isGone) return;
        const error = toApiError(reason);
        setProblem(error);
        if (error.code === 'RIDER_OFFLINE') onRefused();
      } finally {
        isBusy = false;
      }
    };
    void share();
    const timer = setInterval(() => void share(), isDelivering ? 5_000 : 25_000);
    // Browsers stop the position while the page is hidden, so it is sent at once when the rider comes back.
    const onVisible = () => void share();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isGone = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, isDelivering]);

  return { sentAt, problem };
}
