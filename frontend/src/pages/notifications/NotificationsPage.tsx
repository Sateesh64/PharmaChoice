import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { ErrorState } from '../../components/common/ErrorState';
import { PagedList } from '../../components/common/PagedList';
import { PushCard } from '../../components/notifications/PushCard';
import { usePages } from '../../hooks/usePages';
import { toApiError } from '../../services/apiClient';
import { getNotifications, markRead } from '../../services/live.service';
import type { Notification } from '../../types/live';
import { formatDateTime } from '../../utils/format';

/** The same for all four roles. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const notifications = usePages(['notifications', 'list'], getNotifications);
  const read = useMutation({ mutationFn: markRead, onSettled: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }) });
  const open = ({ id, link, readAt }: Notification) => {
    if (!readAt) read.mutate({ ids: [id] });
    if (link) void navigate(link);
  };
  const hasUnread = notifications.data?.pages.some(({ items }) => items.some(({ readAt }) => !readAt));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Notifications</h1>
        {hasUnread ? (
          <Button look="secondary" disabled={read.isPending} onClick={() => read.mutate({ all: true })}>
            Mark all as read
          </Button>
        ) : null}
      </div>
      {read.isError ? <ErrorState error={toApiError(read.error)} /> : null}
      <PagedList query={notifications} label="Loading your notifications" empty="Nothing yet. News about your orders appears here.">
        {(note) => (
          <>
            <span className="flex items-start justify-between gap-3">
              <span className={note.readAt ? '' : 'font-semibold'}>{note.title}</span>
              {note.readAt ? null : <span className="shrink-0 rounded-full bg-brand px-2.5 text-sm font-semibold text-white">New</span>}
            </span>
            <span>{note.body}</span>
            <span className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted">{formatDateTime(note.createdAt)}</span>
              {note.link || !note.readAt ? (
                <button type="button" aria-label={`${note.link ? 'Open' : 'Mark as read'}: ${note.title}`} className="min-h-11 cursor-pointer text-link" onClick={() => open(note)}>
                  {note.link ? 'Open' : 'Mark as read'}
                </button>
              ) : null}
            </span>
          </>
        )}
      </PagedList>
      <PushCard />
    </>
  );
}
