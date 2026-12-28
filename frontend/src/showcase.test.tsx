import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { securityHeaders } from '../securityHeaders';
import { showcasePosition, rideTo } from './services/showcase';
import { handlers, ok, open, sent } from './testing/network';

vi.hoisted(() => {
  import.meta.env.VITE_SHOWCASE = 'true';
});

it('signs in with one press, warns about real data and shows the code of an administrator', async () => {
  let asked: unknown;
  handlers['POST /auth/login'] = (config) => {
    asked = JSON.parse(config.data as string);
    return { status: 202, data: ok({ ...sent, testCode: '482913' }) };
  };
  open('/login');
  expect(screen.getByText(/use nothing real/)).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Administrator' }));
  expect(await screen.findByText('482913')).toBeInTheDocument();
  expect(asked).toEqual({ identifier: 'admin@example.com', password: 'pharma-showcase' });
});

it('moves the invented rider no faster than the API accepts', () => {
  rideTo({ latitude: 17.4326, longitude: 78.4401 }, 0);
  expect(showcasePosition(0)).toEqual({ latitude: 17.4376, longitude: 78.4484 });
  const north = (showcasePosition(10_000).latitude - 17.4376) * 111_320;
  expect(Math.abs(north)).toBeGreaterThan(50);
  expect(Math.abs(north)).toBeLessThan(450);
  expect(showcasePosition(60_000)).toEqual({ latitude: 17.4326, longitude: 78.4401 });
});

it('allows only the own address when the website and the API share it', () => {
  const policy = securityHeaders({ VITE_API_ORIGIN: 'same-origin' })['Content-Security-Policy']!;
  expect(policy).toContain("connect-src 'self' https://*.cashfree.com");
  expect(policy).not.toContain('localhost');
});
