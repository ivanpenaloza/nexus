import { createBrowserAccountStore } from '../browser-account-store';
import { ACCESS_ACCOUNTS_STORAGE_KEY } from '../constants';

afterEach(() => {
  window.localStorage.clear();
});

it('refuses a second account with the same user, whatever its letter case', async () => {
  const accounts = createBrowserAccountStore();
  await accounts.signUp('Ana', 'long-enough');

  expect(await accounts.signUp('ana', 'another-password')).toEqual({
    ok: false,
    reason: 'user-taken',
  });
});

it('never stores the password itself', async () => {
  const accounts = createBrowserAccountStore();
  await accounts.signUp('ana', 'long-enough');

  expect(window.localStorage.getItem(ACCESS_ACCOUNTS_STORAGE_KEY)).not.toContain('long-enough');
});

it('gives the same answer for an unknown user and for a wrong password', async () => {
  const accounts = createBrowserAccountStore();
  await accounts.signUp('ana', 'long-enough');

  expect(await accounts.logIn('ana', 'wrong-password')).toEqual(
    await accounts.logIn('nobody', 'long-enough')
  );
});
