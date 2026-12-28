import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';
import { useAwakeScreen } from '../hooks/useAwakeScreen';
import { useSharePosition } from '../hooks/useSharePosition';
import { usePollEvery } from './LiveContext';
import { ApiError } from '../services/apiClient';
import { getRiderDashboard } from '../services/rider.service';

const useWork = () => {
  const [online, offline] = [usePollEvery(5_000, 30_000), usePollEvery(30_000)];
  const dashboard = useQuery({
    queryKey: ['rider', 'dashboard'],
    queryFn: ({ signal }) => getRiderDashboard(signal),
    staleTime: 0,
    // An offer lasts half a minute, so without live updates the page has to ask often.
    refetchInterval: ({ state }) => (state.data?.isOnline ? online : offline),
    retry: (count, error) => !(error instanceof ApiError && error.code === 'NO_PROFILE') && count < 1,
  });
  const isOnline = dashboard.data?.isOnline ?? false;
  const isDelivering = Boolean(dashboard.data?.active.length);
  const sharing = useSharePosition({ isOnline, isDelivering, onRefused: () => void dashboard.refetch() });
  useAwakeScreen(isDelivering);
  return { dashboard, sharing };
};

const RiderWorkContext = createContext<ReturnType<typeof useWork> | undefined>(undefined);

/** Around every page of a rider, so the position is shared whichever page is open. */
export function RiderWorkProvider({ children }: { children: ReactNode }) {
  return <RiderWorkContext value={useWork()}>{children}</RiderWorkContext>;
}
export function useRiderWork() {
  const work = useContext(RiderWorkContext);
  if (!work) throw new Error('useRiderWork needs a RiderWorkProvider');
  return work;
}
