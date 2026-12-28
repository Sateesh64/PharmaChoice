import { fireEvent, render, screen } from '@testing-library/react';
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from '../App';
import { api, setAccessToken } from '../services/apiClient';
import type { Role } from '../types/auth';

export const session = (role: Role, token = 'token-1') => ({
  accessToken: token,
  expiresInSeconds: 900,
  dashboardPath: `/${role}/dashboard`,
  user: {
    id: '01TEST',
    fullName: 'Asha Rao',
    email: 'asha@example.com',
    emailVerified: false,
    phone: '+919000000001',
    phoneVerified: true,
    hasPassword: true,
    roles: [role],
    status: 'active',
    createdAt: '2026-12-22T00:00:00.000Z',
  },
});
export const sent = { challengeId: '01CODE', sentTo: '+91 90•••••001', expiresInSeconds: 300, resendAfterSeconds: 30, isTest: true };
export const ok = (data: unknown) => ({ success: true, data, meta: { requestId: 'req_1' } });
export const failure = (status: number, code: string, message = code, fields?: object[]) => ({
  status,
  data: { success: false, error: { code, message, fields }, meta: { requestId: 'req_1' } },
});

type Answer = { status: number; data: unknown };
type Handler = (config: InternalAxiosRequestConfig) => Answer;
/** Set the reply for each request, such as handlers['GET /me']. Both lists are emptied before each test. */
export const handlers: Record<string, Handler> = {};
export const calls: string[] = [];

/** Stands in for the network, below the interceptors, so the real token handling runs. */
const adapter = async (config: InternalAxiosRequestConfig) => {
  const key = `${config.method?.toUpperCase()} ${config.url?.replace(/^https?:\/\/[^/]+\/api\/v1/, '')}`;
  calls.push(key);
  const answer = handlers[key]?.(config);
  if (!answer) throw new AxiosError(`No answer for ${key}`, 'ERR_NETWORK', config);
  const response = { ...answer, statusText: '', headers: {}, config };
  if (answer.status >= 400) throw new AxiosError('failed', 'ERR_BAD_REQUEST', config, undefined, response);
  return response;
};

export const open = (path: string, signedInBefore = false) => {
  if (signedInBefore) localStorage.setItem('pharmachoice.signedIn', '1');
  window.history.pushState({}, '', path);
  render(<App />);
};
export const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  for (const key of Object.keys(handlers)) delete handlers[key];
  calls.length = 0;
  api.defaults.adapter = adapter;
  axios.defaults.adapter = adapter;
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setAccessToken(undefined);
  vi.restoreAllMocks();
});

