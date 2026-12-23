import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AccessScreen } from '../access-screen';
import { createBrowserAccountStore } from '../browser-account-store';

afterEach(() => {
  window.localStorage.clear();
});

it('introduces the platform stages on the landing page', () => {
  render(<AccessScreen accounts={createBrowserAccountStore()} onSignedIn={vi.fn()} />);

  for (const stage of [
    'Projects',
    'Pipelines',
    'Training',
    'Evaluation',
    'Registry',
    'Deployment',
  ]) {
    expect(screen.getByRole('heading', { name: stage })).toBeDefined();
  }
});

it('creates an account with a user, a password and its confirmation', async () => {
  const handleStudioEntry = vi.fn();
  render(<AccessScreen accounts={createBrowserAccountStore()} onSignedIn={handleStudioEntry} />);

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  await vi.waitFor(() => expect(handleStudioEntry).toHaveBeenCalledWith('ana'));
});

it('refuses a sign up whose two passwords differ', async () => {
  const handleStudioEntry = vi.fn();
  render(<AccessScreen accounts={createBrowserAccountStore()} onSignedIn={handleStudioEntry} />);

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'different-one');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect((await screen.findByRole('alert')).textContent).toBe('The two passwords do not match.');
  expect(handleStudioEntry).not.toHaveBeenCalled();
});

it('asks only for user and password when logging in', async () => {
  render(<AccessScreen accounts={createBrowserAccountStore()} onSignedIn={vi.fn()} />);

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect(screen.getByLabelText('User')).toBeDefined();
  expect(screen.getByLabelText('Password')).toBeDefined();
  expect(screen.queryByLabelText('Confirm password')).toBeNull();
});

it('logs in an existing account and refuses a wrong password', async () => {
  const accounts = createBrowserAccountStore();
  await accounts.signUp('ana', 'long-enough');
  const handleStudioEntry = vi.fn();
  render(<AccessScreen accounts={accounts} onSignedIn={handleStudioEntry} />);

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.type(screen.getByLabelText('User'), 'ana');
  await userEvent.type(screen.getByLabelText('Password'), 'not-the-one');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'The user or the password is not right.'
  );
  expect(handleStudioEntry).not.toHaveBeenCalled();

  await userEvent.clear(screen.getByLabelText('Password'));
  await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  await vi.waitFor(() => expect(handleStudioEntry).toHaveBeenCalledWith('ana'));
});

it('goes back from the form to the landing page', async () => {
  render(<AccessScreen accounts={createBrowserAccountStore()} onSignedIn={vi.fn()} />);

  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));

  expect(screen.queryByLabelText('User')).toBeNull();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDefined();
});
