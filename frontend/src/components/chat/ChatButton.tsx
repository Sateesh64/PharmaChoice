import { useInfiniteQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { usePollEvery } from '../../context/LiveContext';
import { getChat } from '../../services/live.service';
import type { ChatChannel } from '../../types/live';
import { Button } from '../common/Button';
import { ChatDialog } from './ChatDialog';

/**
 * Opens the chat about one order. It appears once the other side holds the order. The address of the page remembers that
 * the chat is open, so a notification can lead straight to it.
 */
export function ChatButton({ requestId, channel }: { requestId: string; channel: ChatChannel }) {
  const [params, setParams] = useSearchParams();
  const chat = useInfiniteQuery({
    queryKey: ['chat', requestId, channel],
    queryFn: ({ pageParam, signal }) => getChat(requestId, channel, pageParam, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: usePollEvery(15_000),
  });
  const show = (isOpen: boolean) =>
    setParams(
      (current) => {
        if (isOpen) current.set('chat', channel);
        else current.delete('chat');
        return current;
      },
      { replace: true, preventScrollReset: true },
    );
  const newest = chat.data?.pages[0];
  if (!newest?.partner || !(newest.canWrite || newest.messages.length)) return null;
  const { partner, unread } = newest;
  return (
    <>
      <Button look="secondary" className="self-start" onClick={() => show(true)}>
        Message {partner.role === 'customer' ? 'the customer' : partner.role === 'rider' ? 'your rider' : 'the pharmacy'}
        {unread ? <span className="ml-2 rounded-full bg-brand px-2 text-sm text-white">{unread} new</span> : null}
      </Button>
      {params.get('chat') === channel ? <ChatDialog requestId={requestId} channel={channel} query={chat} partner={partner} onClose={() => show(false)} /> : null}
    </>
  );
}
