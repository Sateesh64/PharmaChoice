import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router-dom';
import { useUser } from '../../context/AuthContext';
import { usePollEvery } from '../../context/LiveContext';
import { Icon } from '../common/Icon';
import { countUnread } from '../../services/live.service';

/** In the header of every page. Opens the list, and shows how much is new. */
export function NotificationBell() {
  const { roles } = useUser();
  const { data: unread = 0 } = useQuery({
    queryKey: ['notifications', 'count'],
    queryFn: ({ signal }) => countUnread(signal),
    refetchInterval: usePollEvery(60_000, 300_000),
  });
  return (
    <NavLink
      to={`/${roles[0]}/notifications`}
      aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
      className="relative flex size-11 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10"
    >
      <Icon name="bell" className="size-6" />
      {unread ? (
        <span className="absolute top-0.5 right-0 min-w-5 rounded-full bg-accent px-1 text-center text-sm font-bold text-ink">{unread > 99 ? '99+' : unread}</span>
      ) : null}
    </NavLink>
  );
}
