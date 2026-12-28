import axios from 'axios';
import type { ApiSuccess, Health } from '../types/api';
import { apiOrigin, toApiError } from './apiClient';

/** 503 is a real answer here: the API is running, but MySQL or Redis is not. */
export async function getHealth(signal?: AbortSignal): Promise<Health> {
  try {
    const response = await axios.get<ApiSuccess<Health>>(`${apiOrigin}/health`, {
      signal,
      timeout: 5_000,
      validateStatus: (status) => status === 200 || status === 503,
    });
    if (!response.data?.data?.checks) throw new Error('Not a health reply');
    return response.data.data;
  } catch (error) {
    throw toApiError(error);
  }
}
