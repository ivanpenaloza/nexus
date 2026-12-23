import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ACCESS_SESSION_STORAGE_KEY } from '../access/constants';
import { App } from '../App';
import { DEV_PROFILE_STORAGE_KEY, GH_USER_PARAM } from '../dev-profile';

vi.mock('@michelangelo-ai/rpc', () => ({
  request: vi.fn((queryName: string) =>
    queryName === 'ListProject'
      ? Promise.resolve({ projectList: { items: [] } })
      : Promise.reject(new Error(`Unexpected query: ${queryName}`))
  ),
  normalizeTranscoderError: vi.fn(() => null),
  getRuntimeConfig: vi.fn(() => Promise.resolve({ apiBaseUrl: '' })),
}));

// AppNavBar renders both its desktop and mobile menu variants at once. The inactive variant
// reports as hidden to the accessibility tree, so role queries need `hidden: true`.
const HIDDEN = { hidden: true };

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('shows the landing page with both ways in when nobody is signed in', () => {
  render(<App />);

  expect(
    screen.getByRole('heading', { name: 'Everything a model needs, in one place.' })
  ).toBeDefined();
  expect(screen.getByRole('button', { name: 'Log in' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDefined();
});

it('returns to the landing page when the server says the session is over', async () => {
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ user: 'ada', token: 'session-token' })
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ status: 401, json: () => Promise.resolve({}) }))
  );

  render(<App />);

  expect(await screen.findByRole('button', { name: 'Create account' })).toBeDefined();
  expect(window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY)).toBeNull();
});

it('shows the GitHub profile fetched via ?ghUser= in the nav bar', async () => {
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ user: 'ada', token: 'session-token' })
  );
  window.history.replaceState(null, '', `/?${new URLSearchParams({ [GH_USER_PARAM]: 'ada' })}`);
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        json: () =>
          Promise.resolve({
            name: 'Ada Lovelace',
            email: 'ada@example.com',
            avatar_url: 'https://example.com/a.png',
          }),
      })
    )
  );

  render(<App />);

  expect(
    (await screen.findAllByRole('button', { name: /Ada Lovelace/, ...HIDDEN })).length
  ).toBeGreaterThan(0);
});

it('signs out to clear the session and the cached dev profile', async () => {
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ user: 'ada', token: 'session-token' })
  );
  window.localStorage.setItem(
    DEV_PROFILE_STORAGE_KEY,
    JSON.stringify({
      username: 'ada',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      avatarUrl: 'https://example.com/a.png',
    })
  );
  render(<App />);
  await userEvent.click(
    (await screen.findAllByRole('button', { name: /Ada Lovelace/, ...HIDDEN }))[0]
  );
  await userEvent.click(screen.getByRole('option', { name: 'Sign out' }));

  expect(window.localStorage.getItem(DEV_PROFILE_STORAGE_KEY)).toBeNull();
  expect(window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY)).toBeNull();
});
