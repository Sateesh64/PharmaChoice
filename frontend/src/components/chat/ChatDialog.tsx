import { useQueryClient, type InfiniteData, type UseInfiniteQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQuietChat } from '../../context/LiveContext';
import { toApiError } from '../../services/apiClient';
import { markChatRead, sendChatMessage, type getChat } from '../../services/live.service';
import type { ChatChannel, ChatPage } from '../../types/live';
import { formatDateTime } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { FileButton } from '../forms/FileButton';
import { TextArea } from '../forms/TextArea';
import { Dialog } from '../modals/Dialog';
import { FileViewer } from '../modals/FileViewer';

interface ChatDialogProps {
  requestId: string;
  channel: ChatChannel;
  query: UseInfiniteQueryResult<InfiniteData<Awaited<ReturnType<typeof getChat>>>>;
  partner: NonNullable<ChatPage['partner']>;
  onClose: () => void;
}

function Write({ requestId, channel, onSent }: Pick<ChatDialogProps, 'requestId' | 'channel'> & { onSent: () => Promise<unknown> }) {
  const [photo, setPhoto] = useState<{ id: string; name: string }>();
  // Stays the same until the message has arrived, so trying again never sends it twice.
  const messageId = useRef(crypto.randomUUID());
  const form = useForm({ defaultValues: { body: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ body }) => {
    const text = body.trim();
    await sendChatMessage(requestId, channel, { clientMessageId: messageId.current, ...(text ? { body: text } : {}), ...(photo ? { fileId: photo.id } : {}) });
    messageId.current = crypto.randomUUID();
    form.reset();
    setPhoto(undefined);
    await onSent();
    form.setFocus('body');
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 border-t border-line pt-3">
      <TextArea
        label="Your message"
        rows={2}
        maxLength={1000}
        error={form.formState.errors.body?.message}
        {...form.register('body', { validate: (text) => text.trim() !== '' || photo !== undefined || 'Write a message or add a photo' })}
      />
      {error ? <ErrorState error={error} /> : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <FileButton label={photo ? `Added: ${photo.name}` : 'Add a photo'} purpose="chat" onUploaded={setPhoto} />
        <Button type="submit" disabled={busy}>
          Send
        </Button>
      </div>
    </form>
  );
}

/** The chat of one order. Opening it marks what the other side wrote as read. */
export function ChatDialog({ requestId, channel, query, partner, onClose }: ChatDialogProps) {
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<string>();
  const end = useRef<HTMLLIElement>(null);
  useQuietChat(channel);

  const pages = query.data?.pages ?? [];
  // Pages arrive newest first, and the messages inside a page oldest first.
  const messages = pages.toReversed().flatMap((page) => page.messages);
  const { unread = 0, canWrite = false } = pages[0] ?? {};
  const newestId = messages.at(-1)?.id;

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [newestId]);
  useEffect(() => {
    if (!unread) return undefined;
    const read = () => {
      if (document.hidden) return; // open in a tab behind another one is not read
      void markChatRead(requestId, channel).then(
        () => Promise.all([['chat', requestId], ['notifications']].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
        () => undefined, // tried again with the next message
      );
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [unread, newestId, requestId, channel, queryClient]);

  return (
    <Dialog title={partner.name} onClose={onClose}>
      <p className="text-sm text-muted">
        {partner.role === 'pharmacy' ? 'Your pharmacy.' : partner.role === 'rider' ? 'Your rider. Tell the delivery code only at the door, never here.' : 'The customer of this order.'} Only the two of you can read this.
      </p>
      <ol aria-label="Messages" aria-live="polite" className="flex max-h-[45dvh] flex-col gap-3 overflow-y-auto">
        {query.hasNextPage ? (
          <li className="self-center">
            <Button look="secondary" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              Older messages
            </Button>
          </li>
        ) : null}
        {messages.length ? null : <li className="text-muted">No messages yet.</li>}
        {messages.map((message) => (
          <li
            key={message.id}
            ref={message.id === newestId ? end : undefined}
            className={`flex max-w-[85%] flex-col gap-1 rounded-xl px-3.5 py-2.5 ${message.isMine ? 'self-end bg-brand/10' : 'self-start bg-ground'}`}
          >
            <span className="sr-only">{message.isMine ? 'You' : partner.name}</span>
            {message.body ? <span className="break-words whitespace-pre-wrap">{message.body}</span> : null}
            {message.fileId ? (
              <button type="button" className="min-h-11 cursor-pointer self-start text-link" onClick={() => setViewing(message.fileId)}>
                Open the photo
              </button>
            ) : null}
            <span className="text-sm text-muted">
              {formatDateTime(message.createdAt)}
              {message.isMine && message.readAt ? ', read' : ''}
            </span>
          </li>
        ))}
      </ol>
      {query.isError ? <ErrorState error={toApiError(query.error)} onRetry={() => void query.refetch()} /> : null}
      {canWrite ? (
        <Write requestId={requestId} channel={channel} onSent={() => query.refetch()} />
      ) : (
        <p className="text-muted">You cannot write here any more. For questions about this order, open Help.</p>
      )}
      {viewing ? <FileViewer fileId={viewing} title="Photo from the chat" onClose={() => setViewing(undefined)} /> : null}
    </Dialog>
  );
}
