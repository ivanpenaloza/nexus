import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';

import { AccessScreen } from '../access-screen';
import { createApiAccountStore } from '../api-account-store';
import { useAccessSession } from '../use-access-session';

// The accounts API is the external boundary, so it is stubbed at fetch.
function stubAccountsApi(status: number, body: Record<string, unknown>) {
  const fetchStub = vi.fn((_url: string, _init: RequestInit) =>
    Promise.resolve({ status, json: () => Promise.resolve(body) })
  );
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}

function renderAccessScreen() {
  const handleEntry = vi.fn();
  const accounts = createApiAccountStore();
  render(<AccessScreen accounts={accounts} onSignedIn={handleEntry} />);
  return handleEntry;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('introduces the platform and offers both ways in', () => {
  renderAccessScreen();

  expect(
    screen.getByRole('heading', { name: 'From first experiment to production.' })
  ).toBeDefined();
  expect(screen.getByRole('button', { name: 'Log in' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDefined();
});

it('creates an account with an email, a password and its confirmation', async () => {
  const fetchStub = stubAccountsApi(200, { email: 'ana@bank.com', token: 'session-token' });
  const handleEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ana@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  await vi.waitFor(() => expect(handleEntry).toHaveBeenCalledWith('ana@bank.com', 'session-token'));
  expect(fetchStub).toHaveBeenCalledWith(
    '/api/accounts/sign-up',
    expect.objectContaining({
      body: JSON.stringify({ email: 'ana@bank.com', password: 'long-enough' }),
    })
  );
});

it('refuses a sign up whose two passwords differ without calling the server', async () => {
  const fetchStub = stubAccountsApi(200, { email: 'ana@bank.com', token: 'session-token' });
  const handleEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ana@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'different-one');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect((await screen.findByRole('alert')).textContent).toBe('The two passwords do not match.');
  expect(fetchStub).not.toHaveBeenCalled();
  expect(handleEntry).not.toHaveBeenCalled();
});

it('says so when the email is already taken', async () => {
  stubAccountsApi(409, {
    detail: { error: 'email-taken', message: 'That email already has an account. Log in.' },
  });
  renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ana@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'That email already has an account. Log in.'
  );
});

it('logs in with only an email and a password', async () => {
  const fetchStub = stubAccountsApi(200, { email: 'ana@bank.com', token: 'session-token' });
  const handleEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(screen.queryByLabelText('Confirm password')).toBeNull();
  await userEvent.type(screen.getByLabelText('Email'), 'ana@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  await vi.waitFor(() => expect(handleEntry).toHaveBeenCalledWith('ana@bank.com', 'session-token'));
  expect(fetchStub.mock.calls[0][0]).toBe('/api/accounts/log-in');
});

it('refuses a wrong password', async () => {
  stubAccountsApi(401, {
    detail: { error: 'wrong-credentials', message: 'The email or the password is not right.' },
  });
  const handleEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ana@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'not-the-one');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'The email or the password is not right.'
  );
  expect(handleEntry).not.toHaveBeenCalled();
});

it('goes back from the form to the landing page', async () => {
  renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));

  expect(screen.queryByLabelText('Email')).toBeNull();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDefined();
});

async function signUpAsAna() {
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ana@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

function answer(status: number, body: Record<string, unknown>) {
  return { status, json: () => Promise.resolve(body) };
}

it('asks for the code that was sent before it lets the person in', async () => {
  const fetchStub = stubAccountsApi(202, { code_sent: true });
  const handleEntry = renderAccessScreen();
  await signUpAsAna();

  expect(await screen.findByText('We sent a code of 6 digits to ana@bank.com.')).toBeDefined();
  expect(handleEntry).not.toHaveBeenCalled();

  await userEvent.type(screen.getByLabelText('Code'), '12');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect((await screen.findByRole('alert')).textContent).toBe('The code has 6 digits.');
  expect(fetchStub).toHaveBeenCalledTimes(1);

  fetchStub.mockResolvedValueOnce(answer(201, { email: 'ana@bank.com', token: 'session-token' }));
  await userEvent.clear(screen.getByLabelText('Code'));
  await userEvent.type(screen.getByLabelText('Code'), '123 456');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  await vi.waitFor(() => expect(handleEntry).toHaveBeenCalledWith('ana@bank.com', 'session-token'));
  expect(fetchStub).toHaveBeenLastCalledWith(
    '/api/accounts/confirm',
    expect.objectContaining({
      body: JSON.stringify({ email: 'ana@bank.com', password: 'long-enough', code: '123456' }),
    })
  );
});

it('says why a code did not work and sends another one', async () => {
  const fetchStub = stubAccountsApi(202, { code_sent: true });
  const handleEntry = renderAccessScreen();
  await signUpAsAna();

  fetchStub.mockResolvedValueOnce(
    answer(410, { detail: { message: 'This code no longer works. Ask for another one.' } })
  );
  await userEvent.type(await screen.findByLabelText('Code'), '123456');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'This code no longer works. Ask for another one.'
  );

  await userEvent.click(screen.getByRole('button', { name: 'Send another code' }));
  expect((await screen.findByRole('status')).textContent).toBe('We sent a new code.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(fetchStub.mock.lastCall?.[0]).toBe('/api/accounts/sign-up');
  expect(handleEntry).not.toHaveBeenCalled();
});

it('asks again who has a session of before, when people had a user name', () => {
  window.localStorage.setItem(
    'nexus-access-session',
    JSON.stringify({ user: 'ana', token: 'session-token' })
  );
  const { result } = renderHook(() => useAccessSession(createApiAccountStore()));
  expect(result.current.token).toBeUndefined();
  window.localStorage.clear();
});
