import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';
import { api, setAccessToken } from './services/apiClient';
import { calls, failure, handlers, ok, open, press, sent, session, type } from './testing/network';

describe('protected pages', () => {
  it('asks a visitor to sign in, then opens the page they wanted', async () => {
    handlers['POST /auth/login'] = () => ({ status: 200, data: ok(session('customer')) });
    handlers['GET /auth/sessions'] = () => ({ status: 200, data: ok([]) });
    open('/customer/account');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(calls).toEqual([]); // no needless request for someone who never signed in
    type('Mobile number or email', 'asha@example.com');
    type('Password', 'a long secret');
    press('Sign in');
    expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/customer/account');
  });

  it('refuses another role even when the address is typed by hand', async () => {
    handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session('customer')) });
    open('/admin/dashboard', true);
    expect(await screen.findByRole('heading', { name: 'This area is not for your account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to my dashboard' })).toHaveAttribute('href', '/customer/dashboard');
  });

  it('keeps the person signed in when only the connection failed', async () => {
    open('/rider/dashboard', true);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not reach the server');
    handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session('rider')) });
    press('Try again');
    expect(await screen.findByRole('heading', { name: 'Welcome, Asha Rao' })).toBeInTheDocument();
  });

  it('signs out when the session was ended elsewhere', async () => {
    handlers['POST /auth/refresh'] = () => failure(401, 'SESSION_REVOKED');
    open('/customer/dashboard', true);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it('stays signed in on screen if signing out failed, and leaves once it works', async () => {
    handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session('pharmacy')) });
    open('/pharmacy/dashboard', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const again = await screen.findByRole('button', { name: 'Could not sign out. Try again' });
    handlers['POST /auth/logout'] = () => ({ status: 200, data: ok({}) });
    fireEvent.click(again);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('access token', () => {
  it('is renewed once for several expired requests, which are then repeated', async () => {
    setAccessToken('old');
    handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session('customer', 'new')) });
    handlers['GET /me'] = (config) =>
      AxiosHeaders.from(config.headers).get('Authorization') === 'Bearer new' ? { status: 200, data: ok('fine') } : failure(401, 'NOT_SIGNED_IN');
    const replies = await Promise.all([api.get('/me'), api.get('/me')]);
    expect(replies.map((reply) => reply.data.data)).toEqual(['fine', 'fine']);
    expect(calls.filter((call) => call === 'POST /auth/refresh')).toHaveLength(1);
    expect(JSON.stringify({ ...localStorage })).not.toContain('new');
  });
});

describe('registration', () => {
  const fill = () => {
    type('Full name', 'Asha Rao');
    type('Mobile number', '90000 00001');
    type('Email', 'asha@example.com');
    type('Password', 'a long secret');
    fireEvent.click(screen.getByRole('checkbox'));
  };

  it('explains what is missing without calling the API', async () => {
    open('/register');
    await screen.findByText('Create an account');
    press('Continue');
    expect(await screen.findByText('Enter a 10-digit Indian mobile number')).toBeInTheDocument();
    expect(screen.getByText('Please read and accept the privacy notice')).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it('puts a problem from the API beside its field', async () => {
    handlers['POST /auth/register'] = () => failure(409, 'CONTACT_IN_USE', 'In use', [{ field: 'phone', message: 'Already used' }]);
    open('/register');
    await screen.findByText('Create an account');
    fill();
    press('Continue');
    expect(await screen.findByText('Already used')).toBeInTheDocument();
    expect(screen.getByLabelText('Mobile number')).toHaveAttribute('aria-invalid', 'true');
  });

  it('confirms the number with a code, shows a wrong code, then opens the right dashboard', async () => {
    let body: unknown;
    handlers['POST /auth/register'] = (config) => {
      body = JSON.parse(config.data as string);
      return { status: 201, data: ok(sent) };
    };
    handlers['POST /auth/otp/verify'] = (config) =>
      (JSON.parse(config.data as string) as { code: string }).code === '123456'
        ? { status: 200, data: ok(session('rider')) }
        : failure(400, 'OTP_INVALID', 'That code is not right');
    open('/register?as=rider');
    await screen.findByText('Create an account');
    fill();
    press('Continue');
    expect(await screen.findByText(/Test mode/)).toBeInTheDocument();
    expect(body).toMatchObject({ role: 'rider', phone: '9000000001', acceptedPrivacyVersion: '2026-12-draft' });
    expect(screen.getByRole('button', { name: /Send again in/ })).toBeDisabled();
    type('6-digit code', '000000');
    press('Continue');
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not right');
    type('6-digit code', '123 456');
    press('Continue');
    expect(await screen.findByRole('heading', { name: 'Welcome, Asha Rao' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/rider/dashboard');
  });
});

it('gives an administrator the second step after the password', async () => {
  handlers['POST /auth/login'] = () => ({ status: 202, data: ok(sent) });
  handlers['POST /auth/otp/verify'] = () => ({ status: 200, data: ok(session('admin')) });
  open('/login');
  type('Mobile number or email', 'admin@example.com');
  type('Password', 'a long secret');
  press('Sign in');
  expect(await screen.findByText(/We sent a code/)).toBeInTheDocument();
  type('6-digit code', '123456');
  press('Continue');
  await waitFor(() => expect(window.location.pathname).toBe('/admin/dashboard'));
});

it('resets a forgotten password and returns to sign in', async () => {
  let body: unknown;
  handlers['POST /auth/otp/request'] = () => ({ status: 200, data: ok(sent) });
  handlers['POST /auth/otp/verify'] = () => ({ status: 200, data: ok({ resetToken: 'reset-1', expiresInSeconds: 600 }) });
  handlers['POST /auth/password/reset'] = (config) => {
    body = JSON.parse(config.data as string);
    return { status: 200, data: ok({}) };
  };
  open('/forgot-password');
  await screen.findByText('Forgot password');
  type('Mobile number or email', 'asha@example.com');
  press('Send a code');
  expect(await screen.findByText(/belongs to a confirmed account/)).toBeInTheDocument();
  type('6-digit code', '123456');
  press('Continue');
  await screen.findByRole('heading', { name: 'Choose a new password' });
  type('New password', 'another long secret');
  press('Save new password');
  expect(await screen.findByText(/Your password is changed/)).toBeInTheDocument();
  expect(body).toEqual({ resetToken: 'reset-1', newPassword: 'another long secret' });
});

it('lets someone without a password add one', async () => {
  const withoutPassword = session('customer');
  withoutPassword.user.hasPassword = false;
  let body: unknown;
  handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(withoutPassword) });
  handlers['GET /auth/sessions'] = () => ({ status: 200, data: ok([]) });
  handlers['PUT /me/password'] = (config) => {
    body = JSON.parse(config.data as string);
    return { status: 200, data: ok({ ok: true }) };
  };
  open('/customer/account', true);
  await screen.findByRole('heading', { name: 'Add a password' });
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
  type('New password', 'a long secret');
  press('Add password');
  expect(await screen.findByText(/Password saved/)).toBeInTheDocument();
  expect(body).toEqual({ newPassword: 'a long secret' });
  expect(screen.getByLabelText('Current password')).toBeInTheDocument();
});
