import axios, { isAxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { ApiFailure, ApiSuccess, FieldProblem } from '../types/api';
import type { Session } from '../types/auth';

/** "same-origin" is for a website whose address is not known while it is built. */
const configured = import.meta.env.VITE_API_ORIGIN ?? 'http://localhost:4000';
export const apiOrigin = configured === 'same-origin' ? window.location.origin : configured;

/** Calls the versioned API. The access token is added below, in one place. */
export const api = axios.create({ baseURL: `${apiOrigin}/api/v1`, timeout: 15_000, withCredentials: true });

/** One error type for every screen, with a message that is safe to show. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number | undefined;
  readonly fields: FieldProblem[];
  readonly requestId: string | undefined;

  constructor(message: string, details: { code: string; status?: number; fields?: FieldProblem[]; requestId?: string }) {
    super(message);
    this.name = 'ApiError';
    this.code = details.code;
    this.status = details.status;
    this.fields = details.fields ?? [];
    this.requestId = details.requestId;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isAxiosError<ApiFailure>(error)) {
    const status = error.response?.status;
    const body = error.response?.data;
    if (body?.error?.code) {
      return new ApiError(body.error.message, { ...body.error, status, requestId: body.meta?.requestId });
    }
    if (!error.response) {
      return new ApiError('We could not reach the server. Check your connection and try again.', { code: 'NETWORK_ERROR' });
    }
    return new ApiError('The server gave an unexpected answer. Please try again.', { code: 'UNEXPECTED_RESPONSE', status });
  }
  return new ApiError('Something went wrong. Please try again.', { code: 'UNKNOWN_ERROR' });
}

// The access token lives only in this variable. It is gone when the page closes, and is never put in browser storage.
let accessToken: string | undefined;
let onSessionEnded: () => void = () => undefined;

export const setAccessToken = (token: string | undefined) => {
  accessToken = token;
};
/** For the live connection, which sends the token itself. */
export const getAccessToken = () => accessToken;
export const whenSessionEnds = (listener: () => void) => {
  onSessionEnded = listener;
};

let refreshing: Promise<Session> | undefined;

/**
 * Gets a new access token with the HTTP-only cookie. Calls made together share one request, and a lock makes
 * other tabs wait their turn, so each tab sends the newest cookie.
 */
export function refreshSession(): Promise<Session> {
  const ask = async () => {
    const response = await axios.post<ApiSuccess<Session>>(`${apiOrigin}/api/v1/auth/refresh`, undefined, {
      withCredentials: true,
      timeout: 15_000,
    });
    setAccessToken(response.data.data.accessToken);
    return response.data.data;
  };
  refreshing ??= (navigator.locks ? navigator.locks.request('pharmachoice-refresh', ask) : ask())
    .catch((error: unknown) => {
      throw toApiError(error);
    })
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`);
  return config;
});

type RetriedConfig = InternalAxiosRequestConfig & { isRetry?: boolean };

/** When the access token runs out, gets a new one and repeats the request once. The person notices nothing. */
api.interceptors.response.use(undefined, async (error: unknown) => {
  const problem = toApiError(error);
  const config = isAxiosError(error) ? (error.config as RetriedConfig | undefined) : undefined;
  if (problem.code !== 'NOT_SIGNED_IN' || !config || config.isRetry) throw problem;
  try {
    await refreshSession();
  } catch (refreshError) {
    if (toApiError(refreshError).code === 'SESSION_REVOKED') onSessionEnded();
    throw refreshError;
  }
  config.isRetry = true;
  return api(config);
});
