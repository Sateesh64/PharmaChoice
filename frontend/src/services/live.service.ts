import type { ApiSuccess } from '../types/api';
import type { Announcement, ChatChannel, ChatMessage, ChatPage, Notification } from '../types/live';
import { api } from './apiClient';
import { get, getPage, post } from './customer.service';

type Signal = AbortSignal | undefined;

export const getNotifications = (filter: Record<string, string>, signal?: Signal) => getPage<Notification>('/notifications', filter, signal);
export const countUnread = async (signal?: Signal) => (await get<{ unread: number }>('/notifications/count', undefined, signal)).unread;
export const markRead = (what: { ids: string[] } | { all: true }) => post<{ unread: number }>('/notifications/read', what);

export const savePushToken = async (token: string) => (await api.put<ApiSuccess<{ isTest: boolean }>>('/me/push-token', { token })).data.data;
export const removePushToken = () => api.delete('/me/push-token');

export const getAnnouncements = (filter: Record<string, string>, signal?: Signal) => getPage<Announcement>('/admin/notifications', filter, signal);
export const announce = (body: Pick<Announcement, 'audience' | 'title' | 'body'>) => post<Announcement>('/admin/notifications', body);

const chatPath = (requestId: string, channel: ChatChannel) => `/requests/${requestId}/messages/${channel}`;
export async function getChat(requestId: string, channel: ChatChannel, cursor: string, signal?: Signal) {
  const { data } = await api.get<ApiSuccess<ChatPage> & { meta: { nextCursor?: string | null } }>(chatPath(requestId, channel), { params: cursor ? { cursor } : {}, signal });
  return { ...data.data, nextCursor: data.meta.nextCursor ?? null };
}
/** The ID stays the same when a message is sent again, so losing the connection never sends it twice. */
export const sendChatMessage = (requestId: string, channel: ChatChannel, body: { clientMessageId: string; body?: string; fileId?: string }) =>
  post<ChatMessage>(chatPath(requestId, channel), body);
export const markChatRead = (requestId: string, channel: ChatChannel) => post<{ read: true }>(`${chatPath(requestId, channel)}/read`);
