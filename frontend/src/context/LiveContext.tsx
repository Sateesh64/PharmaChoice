import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../components/notifications/Toasts';
import { forgetPush, isPushOn, isPushTest, registerPush, showTestPush } from '../services/push';
import { openLiveConnection } from '../services/socket';
import type { LiveMessages, LiveTopic } from '../types/live';
import type { LiveRider, Tracking } from '../types/rider';
import { useAuth } from './AuthContext';

/** What a page has to load again. A page that is not open loads it when it opens. */
const keysOf: Record<LiveTopic, (id?: string) => QueryKey[]> = {
  order: (id) => [
    // The map and the delivery code follow the status of the order by themselves.
    ...['request', 'inbox-request', 'order-rider', 'chat'].map((name) => (id ? [name, id] : [name])),
    ...['requests', 'payment', 'payments', 'refunds', 'inbox'].map((name) => [name]),
    ...['dashboard', 'delivery', 'deliveries', 'earnings'].map((name) => ['rider', name]),
    // Not the page of one order: each reading of it is written to the log.
    ...['orders', 'overview', 'deliveries', 'live-riders'].map((name) => ['admin', name]),
  ],
  inbox: () => [['inbox']],
  offers: () => [['rider', 'dashboard']],
  chat: (id) => [id ? ['chat', id] : ['chat']],
  refunds: () => [['refunds'], ['payments'], ['admin', 'refunds'], ['admin', 'payments'], ['admin', 'overview']],
  complaints: (id) => [
    ['complaints'],
    id ? ['complaint', id] : ['complaint'],
    id ? ['admin', 'complaint', id] : ['admin', 'complaint'],
    ['admin', 'complaints'],
    ['admin', 'overview'],
  ],
  account: () => [['business'], ['documents'], ['rider', 'profile'], ['rider', 'dashboard'], ...['pharmacies', 'pharmacy', 'riders', 'rider', 'overview'].map((name) => ['admin', name])],
  notifications: () => [['notifications'], ['admin', 'announcements']],
};
const topics = Object.keys(keysOf) as LiveTopic[];

type Listener = <Name extends keyof LiveMessages>(name: Name, message: LiveMessages[Name]) => void;
interface Live {
  isLive: boolean;
  listeners: Set<Listener>;
  /** The kind of notification that would only repeat what the open chat shows. */
  openChat: RefObject<string | undefined>;
}
const LiveContext = createContext<Live>({ isLive: false, listeners: new Set(), openChat: { current: undefined } });

/** Keeps every page up to date while somebody is signed in, and tells them what happened. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { state, forget } = useAuth();
  const userId = state.status === 'signedIn' ? state.user.id : undefined;
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [isLive, setIsLive] = useState(false);
  const [listeners] = useState(() => new Set<Listener>());
  const openChat = useRef<string | undefined>(undefined);

  const reload = (topic: LiveTopic, id?: string) => {
    for (const queryKey of keysOf[topic](id)) void queryClient.invalidateQueries({ queryKey });
  };
  /** Moves the rider on the maps without asking the API again. */
  const showPosition = ({ requestId, etaMinutes, ...point }: LiveMessages['position']) => {
    const position = { ...point, isStale: false };
    queryClient.setQueriesData<Tracking>({ queryKey: ['tracking', requestId] }, (old) => {
      if (!old) return undefined;
      const { etaMinutes: _before, ...rest } = old;
      return { ...rest, position, ...(etaMinutes === undefined ? {} : { etaMinutes }) };
    });
    queryClient.setQueryData<LiveRider[]>(['admin', 'live-riders'], (old) => old?.map((rider) => (rider.requestId === requestId ? { ...rider, position } : rider)));
  };
  const onMessage = useEffectEvent(<Name extends keyof LiveMessages>(name: Name, message: LiveMessages[Name]) => {
    for (const listener of listeners) listener(name, message);
    if (name === 'changed') {
      const { topic, id } = message as LiveMessages['changed'];
      reload(topic, id);
    }
    if (name === 'position') showPosition(message as LiveMessages['position']);
    if (name === 'chat_read') reload('chat', (message as LiveMessages['chat_read']).requestId);
    if (name !== 'notification') return;
    const note = message as LiveMessages['notification'];
    reload('notifications');
    if (document.hidden) {
      if (isPushOn() && isPushTest()) void showTestPush(note).catch(() => undefined);
      return;
    }
    if (openChat.current === note.type && note.link?.startsWith(window.location.pathname)) return;
    if (note.link === window.location.pathname) return; // the page itself shows the news, and a message would cover its buttons
    toast(note.title, note.link ?? undefined);
  });
  const onOpen = useEffectEvent((event: MessageEvent<{ open?: string }>) => {
    if (event.data.open?.startsWith('/')) void navigate(event.data.open);
  });

  useEffect(() => {
    if (!userId) return undefined;
    let wasLive = false;
    const close = openLiveConnection({
      onMessage,
      onSignedOut: forget,
      onStateChange: (next) => {
        setIsLive(next);
        // What happened without a connection was not heard, so everything is loaded again.
        if (next && wasLive) for (const topic of topics) reload(topic);
        wasLive ||= next;
      },
    });
    if (isPushOn()) void registerPush().catch(() => undefined); // tried again at the next visit
    return () => {
      close();
      setIsLive(false);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (state.status === 'signedOut') forgetPush();
  }, [state.status]);

  // A press on a push message, passed on by the service worker.
  useEffect(() => {
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    worker?.addEventListener('message', onOpen);
    return () => worker?.removeEventListener('message', onOpen);
  }, []);

  const value = useMemo(() => ({ isLive, listeners, openChat }), [isLive, listeners]);
  return <LiveContext value={value}>{children}</LiveContext>;
}

/** How often a page asks again by itself: seldom while live updates arrive, and as often as needed when they do not. */
export function usePollEvery(milliseconds: number, whileLive = 60_000): number {
  return useContext(LiveContext).isLive ? Math.max(milliseconds, whileLive) : milliseconds;
}

/** Runs for each live message of one kind while the component is on the page. */
export function useLiveMessage<Name extends keyof LiveMessages>(name: Name, work: (message: LiveMessages[Name]) => void): void {
  const { listeners } = useContext(LiveContext);
  const onMessage = useEffectEvent(work);
  useEffect(() => {
    const listener: Listener = (kind, message) => {
      if ((kind as string) === name) onMessage(message as unknown as LiveMessages[Name]);
    };
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, [listeners, name]);
}

/** While this chat is open, its messages are not announced again. */
export function useQuietChat(channel: string): void {
  const { openChat } = useContext(LiveContext);
  useEffect(() => {
    openChat.current = `chat.${channel}`;
    return () => {
      openChat.current = undefined;
    };
  }, [openChat, channel]);
}
