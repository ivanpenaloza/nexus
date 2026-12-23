import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AccessScreen } from '../access-screen';
import { createApiAccountStore } from '../api-account-store';

// The accounts API is the external boundary, so it is stubbed at fetch.
function stubAccountsApi(status: number, body: Record<string, string>) {
  const fetchStub = vi.fn((_url: string, _init: RequestInit) =>
    Promise.resolve({ status, json: () => Promise.resolve(body) })
  );
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}

function renderAccessScreen() {
  const handleStudioEntry = vi.fn();
  const accounts = createApiAccountStore(() => Promise.resolve('https://nexus.test/'));
  render(<AccessScreen accounts={accounts} onSignedIn={handleStudioEntry} />);
  return handleStudioEntry;
}

afterEach(() => {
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

it('creates an account with a user, a password and its confirmation', async () => {
  const fetchStub = stubAccountsApi(200, { user: 'ana', token: 'session-token' });
  const handleStudioEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  await vi.waitFor(() => expect(handleStudioEntry).toHaveBeenCalledWith('ana', 'session-token'));
  expect(fetchStub).toHaveBeenCalledWith(
    'https://nexus.test/michelangelo.api.accounts/SignUp',
    expect.objectContaining({ body: JSON.stringify({ user: 'ana', password: 'long-enough' }) })
  );
});

it('refuses a sign up whose two passwords differ without calling the server', async () => {
  const fetchStub = stubAccountsApi(200, { user: 'ana', token: 'session-token' });
  const handleStudioEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'different-one');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect((await screen.findByRole('alert')).textContent).toBe('The two passwords do not match.');
  expect(fetchStub).not.toHaveBeenCalled();
  expect(handleStudioEntry).not.toHaveBeenCalled();
});

it('says so when the user is already taken', async () => {
  stubAccountsApi(409, { error: 'user-taken' });
  renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'That user already exists. Log in, or choose another user.'
  );
});

it('logs in with only a user and a password', async () => {
  const fetchStub = stubAccountsApi(200, { user: 'ana', token: 'session-token' });
  const handleStudioEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(screen.queryByLabelText('Confirm password')).toBeNull();
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  await vi.waitFor(() => expect(handleStudioEntry).toHaveBeenCalledWith('ana', 'session-token'));
  expect(fetchStub.mock.calls[0][0]).toBe('https://nexus.test/michelangelo.api.accounts/LogIn');
});

it('refuses a wrong password', async () => {
  stubAccountsApi(401, { error: 'wrong-credentials' });
  const handleStudioEntry = renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'not-the-one');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'The user or the password is not right.'
  );
  expect(handleStudioEntry).not.toHaveBeenCalled();
});

it('goes back from the form to the landing page', async () => {
  renderAccessScreen();

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));

  expect(screen.queryByLabelText('User')).toBeNull();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDefined();
});
