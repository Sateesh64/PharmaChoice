import { fireEvent, render, screen } from '@testing-library/react';
import axios, { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { toApiError } from './services/apiClient';

const reply = (database: string, redis: string) => ({
  data: { success: true, data: { status: 'ok', checks: { database, redis } }, meta: { requestId: 'req_1' } },
});

beforeEach(() => window.history.pushState({}, '', '/status'));
afterEach(() => vi.restoreAllMocks());

describe('status page', () => {
  it('shows a loading state, then the result', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue(reply('up', 'up'));
    render(<App />);
    expect(await screen.findByRole('status', { name: 'Checking the system' })).toBeInTheDocument();
    expect(await screen.findAllByText('Working')).toHaveLength(3);
  });

  it('says which part is down', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue(reply('up', 'down'));
    render(<App />);
    expect((await screen.findByText('Redis')).parentElement).toHaveTextContent('Not reachable');
    expect(screen.getByText('MySQL').parentElement).toHaveTextContent('Working');
  });

  it('explains a lost connection and recovers on retry', async () => {
    const get = vi.spyOn(axios, 'get').mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not reach the server');
    get.mockResolvedValue(reply('up', 'up'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByText('Working')).toHaveLength(3);
  });
});

it('shows a page for an unknown address', () => {
  window.history.pushState({}, '', '/nowhere');
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
});

it('keeps the code, fields and reference from an API error', () => {
  const response = {
    status: 400,
    data: {
      success: false,
      error: { code: 'VALIDATION_FAILED', message: 'Please check', fields: [{ field: 'phone', message: 'Too short' }] },
      meta: { requestId: 'req_9' },
    },
  } as AxiosResponse;
  const error = toApiError(new AxiosError('Bad', 'ERR_BAD_REQUEST', undefined, undefined, response));
  expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400, requestId: 'req_9', fields: [{ field: 'phone' }] });
});
