import type { ApiSuccess } from '../types/api';
import type { CodeSent, Device, ResetGrant, Role, Session, User } from '../types/auth';
import { api } from './apiClient';

export interface Registration {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  role: Exclude<Role, 'admin'>;
  acceptedPrivacyVersion: string;
}

const post = async <T>(path: string, body?: object): Promise<T> => (await api.post<ApiSuccess<T>>(path, body)).data.data;

export const register = (body: Registration) => post<CodeSent>('/auth/register', body);
export const requestCode = (destination: string, purpose: 'login' | 'reset_password') =>
  post<CodeSent>('/auth/otp/request', { destination, purpose });
export const verifyCode = (challengeId: string, code: string) => post<Session | ResetGrant>('/auth/otp/verify', { challengeId, code });
/** An administrator gets CodeSent instead of a session, because a second step is needed. */
export const login = (identifier: string, password: string) => post<Session | CodeSent>('/auth/login', { identifier, password });
export const resetPassword = (resetToken: string, newPassword: string) => post<unknown>('/auth/password/reset', { resetToken, newPassword });
export const logout = () => post<unknown>('/auth/logout');

export const changePassword = (body: { currentPassword?: string; newPassword: string }) => api.put('/me/password', body);
export const getDevices = async (signal?: AbortSignal) => (await api.get<ApiSuccess<Device[]>>('/auth/sessions', { signal })).data.data;
export const endDevice = (id: string) => api.delete(`/auth/sessions/${id}`);

export const renameUser = async (fullName: string) => (await api.patch<ApiSuccess<User>>('/me', { fullName })).data.data;
export const requestContactChange = (body: { email?: string; phone?: string; currentPassword?: string }) =>
  post<CodeSent>('/me/contact-change', body);
export const confirmContactChange = (challengeId: string, code: string) => post<User>('/me/contact-change/confirm', { challengeId, code });
export const closeAccount = (currentPassword: string) => api.delete('/me', { data: { currentPassword } });
