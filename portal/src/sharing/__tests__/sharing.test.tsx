import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { App } from '../../app';

import type { Share, ShareRequest } from '../../api/types';

vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn() } }));

const AT = '2026-12-23T18:00:00Z';
const PROJECT = {
  key: 'cards',
  name: 'Cards',
  description: '',
  created_by: 'ana@bank.com',
  created_at: AT,
  role: 'owner',
  models: 1,
  evaluations: 2,
  is_sample: false,
};
const EVALUATION = {
  id: 7,
  name: 'August 2026',
  model: 'default',
  model_name: 'Default',
  version: 3,
  status: 'succeeded',
  filename: 'august.csv',
  data_from: '2026-08-01',
  data_to: '2026-08-31',
  created_by: 'ana@bank.com',
  created_at: AT,
  headline: [],
  checks_passed: true,
  error: null,
  report: { rows: 24000, rows_dropped: 0, kpis: [], checks: [], segments: [], charts: [] },
};
const SHARE: Share = {
  number: 4,
  key: 'the-key',
  kind: 'evaluation',
  id: 7,
  model: null,
  name: 'August 2026',
  about: 'Default, version 3',
  is_open: false,
  is_behind: false,
  created_by: 'ana@bank.com',
  created_at: AT,
  people: [],
};
const person = (email: string, more: object = {}) => ({
  email,
  added_at: AT,
  sent_at: null,
  opened_at: null,
  ...more,
});
const MODEL = {
  key: 'default',
  name: 'Default',
  model_type: 'binary',
  description: '',
  created_by: '',
  created_at: AT,
  versions: [{ version: 3, stage: 'production', notes: '', created_by: '', created_at: AT }],
};

type Answer = { status?: number; body?: unknown };
type Call = { method: string; url: string; body?: unknown; headers: Record<string, string> };

/** An API with these answers. A function gets the body that was sent. */
type Answers = Record<string, Answer | ((body: never) => Answer | Promise<Answer>)>;
function serve(answers: Answers): Call[] {
  const calls: Call[] = [];
  const all: typeof answers = {
    'GET /accounts/session': { body: { email: 'ana@bank.com' } },
    'GET /health': { body: { status: 'ok', environment: 'production' } },
    'GET /shares': { body: [] },
    'GET /catalog': { body: [] },
    ...answers,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string, init: RequestInit = {}) => {
      const [method, url] = [init.method ?? 'GET', address.replace('/api', '')];
      const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body, headers: init.headers as Record<string, string> });
      const found = all[`${method} ${url}`];
      if (!found) throw new Error(`no answer: ${method} ${url}`);
      const { status = 200, body: reply } =
        typeof found === 'function' ? await found(body as never) : found;
      return { status, ok: status < 300, json: () => Promise.resolve(reply) };
    })
  );
  return calls;
}

const start = (address: string) => {
  window.history.pushState({}, '', address);
  render(<App />);
};
const logIn = (email = 'ana@bank.com') =>
  window.localStorage.setItem(ACCESS_SESSION_STORAGE_KEY, JSON.stringify({ email, token: 't' }));
const changes = (calls: Call[]) =>
  calls.filter((c) => c.method !== 'GET').map(({ method, url, body }) => [method, url, body]);

const copied = vi.fn();
beforeEach(() => {
  copied.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: copied },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.pushState({}, '', '/');
});

// The window of the owner ------------------------------------------------------------

const REPORT = {
  'GET /projects/cards': { body: PROJECT },
  'GET /projects/cards/evaluations/7': { body: EVALUATION },
};
const S = '/projects/cards/shares';

const refusal = (status: number, error: string, message: string): Answer => ({
  status,
  body: { detail: { error, message } },
});
const LEO = person('leo@bank.com');
const EVA = person('eva@bank.com');
const WITH_LEO = { ...SHARE, people: [LEO] };

/** The API of what is shared, which remembers it. A test can change it as another owner would. */
function keepShares(shares: Share[], open_links = true) {
  const now = { shares };
  let made = shares.length;
  const edit = (number: number, how: (share: Share) => Partial<Share>): Answer => {
    const found = now.shares.find((share) => share.number === number);
    if (!found) return refusal(404, 'not-found', 'This is no longer shared.');
    const changed = { ...found, ...how(found) };
    now.shares = now.shares.map((share) => (share === found ? changed : share));
    return { body: changed };
  };
  const answers: Answers = {
    [`GET ${S}`]: () => ({ body: { open_links, shares: now.shares } }),
    [`POST ${S}`]: ({ email, is_open }: ShareRequest) => {
      if (email?.endsWith('@else.com')) {
        return refusal(422, 'invalid-email', 'Use an address of gmail.com.');
      }
      if (!now.shares.length) {
        made += 1;
        const key = made === 1 ? 'the-key' : `the-key-${made}`;
        now.shares = [{ ...SHARE, number: 3 + made, key }];
      }
      return edit(now.shares[0].number, (share) => ({
        is_open: is_open ?? share.is_open,
        people: email ? [...share.people, person(email)] : share.people,
      }));
    },
  };
  for (const n of [4, 5]) {
    answers[`PATCH ${S}/${n}`] = (body: Partial<Share>) => edit(n, () => body);
    answers[`POST ${S}/${n}/new-link`] = () => edit(n, () => ({ key: 'new-key' }));
    answers[`DELETE ${S}/${n}`] = () => {
      const isShared = now.shares.some((share) => share.number === n);
      now.shares = now.shares.filter((share) => share.number !== n);
      return isShared ? { status: 204 } : edit(n, () => ({}));
    };
    for (const { email } of [LEO, EVA]) {
      answers[`DELETE ${S}/${n}/people/${encodeURIComponent(email)}`] = () =>
        edit(n, ({ people }) => ({ people: people.filter((one) => one.email !== email) }));
    }
  }
  return { now, answers };
}

async function openWindow(shares: Share[], extra: Answers = {}, open_links = true) {
  logIn();
  const { now, answers } = keepShares(shares, open_links);
  const calls = serve({ ...REPORT, ...answers, ...extra });
  start('/p/cards/evaluations/7');
  await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
  const element = await screen.findByRole('dialog', { name: 'Share “August 2026”' });
  const dialog = within(element);
  const press = (name: string, role = 'button') =>
    userEvent.click(dialog.getByRole(role, { name }));
  const isOn = (name: string) =>
    dialog.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';
  return { now, answers, calls, dialog, press, isOn };
}
const ANYONE = 'Anyone with the link';
const ONLY = 'Only these people';
const REPORT_7 = { kind: 'evaluation', id: 7 };
const link = (key: string) => `${window.location.origin}/s/${key}`;
/** An answer that comes when the test says so. */
function later(): { answer: Promise<void>; arrive: () => void } {
  let arrive = () => {};
  const answer = new Promise<void>((resolve) => (arrive = resolve));
  return { answer, arrive };
}

it('shares a report with a person, and says what they will see', async () => {
  const { calls, dialog, press } = await openWindow([]);
  expect(dialog.getByText('Only this report: Default, version 3.')).toBeDefined();
  expect(dialog.getByText(/not the model or the project\. View only/)).toBeDefined();
  expect(dialog.queryByRole('button', { name: 'Stop sharing' })).toBeNull();

  await userEvent.type(dialog.getByLabelText('Share with a person'), 'leo@bank.com');
  await press('Send');

  expect(await dialog.findByText('leo@bank.com')).toBeDefined();
  expect(dialog.getByText(/No email was sent: tell them to look in/)).toBeDefined();
  expect(changes(calls)).toEqual([['POST', S, { ...REPORT_7, email: 'leo@bank.com' }]]);
  await press('Done');
  expect(await screen.findByText('1 person')).toBeDefined();
});

// The first time, a link that nobody can open, and one that only some people can.
it.each([[[]], [[SHARE]], [[WITH_LEO]]])('copies a link for anyone', async (shares: Share[]) => {
  const { calls, dialog, press, isOn } = await openWindow(shares);
  expect(dialog.getByText(/“Copy link” lets anyone who has the link open it/)).toBeDefined();
  await press('Copy link');
  expect(await dialog.findByRole('button', { name: 'Link copied' })).toBeDefined();
  expect(dialog.getByRole('status').textContent).toBe('Link copied');
  expect(copied).toHaveBeenCalledWith(link('the-key'));
  expect(changes(calls)).toEqual([['POST', S, { ...REPORT_7, is_open: true }]]);
  expect(isOn(ANYONE)).toBe(true);
  expect(dialog.getByText(/can open it, without an account/)).toBeDefined();
});

it('keeps the link closed for an owner who says that it is only for these people', async () => {
  const { now, dialog, press, isOn } = await openWindow([{ ...WITH_LEO, is_open: true }]);
  await press(ONLY, 'radio');
  await waitFor(() => expect(isOn(ONLY)).toBe(true));
  expect(dialog.queryByText(/“Copy link” lets anyone/)).toBeNull();
  await press('Copy link');
  expect(await dialog.findByRole('button', { name: 'Link copied' })).toBeDefined();
  expect(copied).toHaveBeenCalledWith(link('the-key'));
  expect(now.shares[0].is_open).toBe(false);

  // It was said of that share, and not of the next one.
  await press('Stop sharing');
  await press('Stop sharing');
  await waitFor(() => expect(dialog.queryByText('leo@bank.com')).toBeNull());
  await press('Copy link'); // it is now where that button was, and a second press does nothing
  expect(now.shares).toEqual([]);
  await new Promise((resolve) => setTimeout(resolve, 650));
  await userEvent.type(dialog.getByLabelText('Share with a person'), 'eva@bank.com');
  await press('Send');
  await dialog.findByText('eva@bank.com');
  await press('Copy link');
  await waitFor(() => expect(copied).toHaveBeenLastCalledWith(link('the-key-2')));
  expect(now.shares[0].is_open).toBe(true);
});

it('does not copy a link that could not be opened to anyone', async () => {
  const { dialog, press } = await openWindow([SHARE], {
    [`POST ${S}`]: refusal(409, 'x', 'Not possible.'),
  });
  await press('Copy link');
  expect((await dialog.findByRole('alert')).textContent).toBe('Not possible.');
  expect(copied).not.toHaveBeenCalled();
});

it('shows the link when the browser does not let the page copy it', async () => {
  copied.mockRejectedValue(new Error('not allowed'));
  const { dialog, press } = await openWindow([{ ...SHARE, is_open: true }]);
  await press('Copy link');
  const field = await dialog.findByLabelText<HTMLInputElement>('Copy this link');
  expect(field.value).toBe(link('the-key'));
});

it('lets anyone with the link open it, and closes it again', async () => {
  const { now, dialog, press } = await openWindow([SHARE]);
  await press(ANYONE, 'radio');
  expect(await dialog.findByText(/can open it, without an account/)).toBeDefined();
  expect(screen.getAllByText(ANYONE)).toHaveLength(2); // also beside the button
  expect(now.shares[0].is_open).toBe(true);
  await press(ONLY, 'radio');
  expect(await dialog.findByText(/Only the people of this project can open it/)).toBeDefined();
  expect(now.shares[0].is_open).toBe(false);
});

it('does not offer open links where they are not allowed', async () => {
  const { dialog } = await openWindow([{ ...SHARE, is_open: true }], {}, false);
  expect(dialog.queryByRole('radio')).toBeNull();
  expect(dialog.getByText(/Add a person first/)).toBeDefined();
  expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Copy link' }).disabled).toBe(true);
});

it('asks before it stops sharing or makes a new link', async () => {
  const shared = { ...SHARE, people: [{ ...LEO, opened_at: AT }] };
  const { calls, dialog, press } = await openWindow([shared]);
  expect(dialog.getByText(/^Opened 23 Dec 2026/)).toBeDefined();
  await press('Make a new link');
  expect(changes(calls)).toEqual([]);
  await press('Make a new link');
  await userEvent.click(await dialog.findByRole('button', { name: 'New link made' }));
  await waitFor(() => expect(copied).toHaveBeenCalledWith(link('new-key')));

  await press('Stop sharing');
  await press('Keep sharing');
  await press('Stop sharing');
  await press('Stop sharing');
  await waitFor(() => expect(dialog.queryByText('leo@bank.com')).toBeNull());
  expect(changes(calls).map(([method, url]) => [method, url])).toEqual([
    ['POST', `${S}/4/new-link`],
    ['POST', S],
    ['DELETE', `${S}/4`],
  ]);
});

it('says why a person could not be added, and shares nothing', async () => {
  const { now, dialog, press } = await openWindow([]);
  const field = dialog.getByLabelText<HTMLInputElement>('Share with a person');
  await userEvent.type(field, 'leo@else.com');
  await press('Send');
  expect((await dialog.findByRole('alert')).textContent).toBe('Use an address of gmail.com.');
  expect(field.value).toBe('leo@else.com');
  expect(now.shares).toEqual([]);
  expect(dialog.queryByRole('button', { name: 'Stop sharing' })).toBeNull();
});

// Someone else changes it while the window is open: another owner, or the same one in a tab.

it('copies the link of now, also when it was replaced, closed or stopped elsewhere', async () => {
  const { now, press } = await openWindow([{ ...SHARE, is_open: true }]);
  now.shares = [{ ...SHARE, key: 'replaced' }];
  await press('Copy link');
  await waitFor(() => expect(copied).toHaveBeenLastCalledWith(link('replaced')));
  expect(now.shares[0].is_open).toBe(true);
  now.shares = [];
  await press('Link copied');
  await waitFor(() => expect(copied).toHaveBeenLastCalledWith(link('the-key-2')));
  expect(now.shares[0].is_open).toBe(true);
});

it('closes a link that was opened elsewhere', async () => {
  const { now, press, isOn } = await openWindow([WITH_LEO]);
  now.shares = [{ ...WITH_LEO, is_open: true }];
  await press(ONLY, 'radio');
  await waitFor(() => expect(now.shares[0].is_open).toBe(false));
  expect(isOn(ONLY)).toBe(true);
});

it('closes a link that was made elsewhere since the window opened', async () => {
  const { now, calls, dialog, press, isOn } = await openWindow([]);
  await press(ONLY, 'radio');
  expect(changes(calls)).toEqual([]); // there is nothing to close
  now.shares = [{ ...WITH_LEO, is_open: true }];
  await press(ONLY, 'radio');
  expect(await dialog.findByText('leo@bank.com')).toBeDefined();
  await waitFor(() => expect(isOn(ONLY)).toBe(true));
  expect(now.shares[0].is_open).toBe(false);
});

it('never closes a link that the window shows as open to anyone', async () => {
  const { now, dialog, press, isOn } = await openWindow([WITH_LEO]);
  await press(ONLY, 'radio');
  await waitFor(() => expect(isOn(ONLY)).toBe(true));
  now.shares = [{ ...WITH_LEO, is_open: true }]; // by another owner
  window.dispatchEvent(new Event('visibilitychange')); // back in this tab, it reads it again
  await waitFor(() => expect(isOn(ANYONE)).toBe(true));
  await press('Copy link');
  expect(await dialog.findByRole('button', { name: 'Link copied' })).toBeDefined();
  expect(now.shares[0].is_open).toBe(true);
});

it('sees that it was stopped elsewhere, and can share it again', async () => {
  const { now, dialog, press } = await openWindow([WITH_LEO]);
  now.shares = [];
  await press('Remove leo@bank.com');
  await waitFor(() => expect(dialog.queryByText('leo@bank.com')).toBeNull());
  expect(dialog.queryByRole('button', { name: 'Stop sharing' })).toBeNull();
  await userEvent.type(dialog.getByLabelText('Share with a person'), 'eva@bank.com');
  await press('Send');
  expect(await dialog.findByText('eva@bank.com')).toBeDefined();
});

it('is not an error to stop what someone else has just stopped', async () => {
  const { now, dialog, press } = await openWindow([WITH_LEO]);
  now.shares = [];
  await press('Stop sharing');
  await press('Stop sharing');
  await waitFor(() => expect(dialog.queryByText('leo@bank.com')).toBeNull());
  expect(dialog.queryByRole('alert')).toBeNull();
});

it('waits for one change before it takes another', async () => {
  const { answer, arrive } = later();
  const { now, answers } = keepShares([SHARE]);
  const opened = await openWindow([SHARE], {
    ...answers,
    [`POST ${S}`]: async (body: ShareRequest) => {
      await answer;
      return (answers[`POST ${S}`] as (body: ShareRequest) => Answer)(body);
    },
  });
  const choice = () => opened.dialog.getByRole<HTMLButtonElement>('radio', { name: ONLY });
  await opened.press(ANYONE, 'radio');
  await waitFor(() => expect(choice().disabled).toBe(true));
  arrive();
  await waitFor(() => expect(opened.isOn(ANYONE)).toBe(true));
  await opened.press(ONLY, 'radio');
  await waitFor(() => expect(now.shares[0].is_open).toBe(false));
});

it('removes one person, however fast it is pressed', async () => {
  const { now, dialog, press } = await openWindow([{ ...SHARE, people: [LEO, EVA] }]);
  await press('Remove leo@bank.com');
  await waitFor(() => expect(dialog.queryByText('leo@bank.com')).toBeNull());
  await press('Remove eva@bank.com'); // it is now under the same pointer
  expect(now.shares[0].people).toEqual([EVA]);
  await new Promise((resolve) => setTimeout(resolve, 650));
  await press('Remove eva@bank.com');
  await waitFor(() => expect(now.shares[0].people).toEqual([]));
});

it('says nothing of who can open it until it knows', async () => {
  const { answer, arrive } = later();
  const open = { ...WITH_LEO, is_open: true };
  let isDown = true;
  const { dialog, press } = await openWindow([open], {
    [`GET ${S}`]: async () => {
      await answer;
      if (isDown) return refusal(500, 'error', 'It is asleep.');
      return { body: { open_links: true, shares: [open] } };
    },
  });
  const knowsNothing = () => {
    expect(dialog.queryByRole('radio')).toBeNull();
    expect(dialog.queryByText(/can open it/)).toBeNull();
    const copy = dialog.getByRole<HTMLButtonElement>('button', { name: 'Copy link' });
    expect(copy.disabled).toBe(true);
  };
  knowsNothing();
  arrive();
  expect((await dialog.findByRole('alert')).textContent).toBe('It is asleep.');
  knowsNothing();
  isDown = false;
  await press('Try again');
  expect(await dialog.findByText(/can open it, without an account/)).toBeDefined();
});

it.each(['viewer', 'editor'])('does not let a person who is %s share', async (role) => {
  logIn();
  const calls = serve({ ...REPORT, 'GET /projects/cards': { body: { ...PROJECT, role } } });
  start('/p/cards/evaluations/7');
  await screen.findByRole('button', { name: 'Print' });
  await screen.findByRole('link', { name: 'Cards' });
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  expect(calls.some(({ url }) => url === S)).toBe(false);
});

it('shows the owner everything that is shared, to change it', async () => {
  logIn();
  const settings = { evaluations: [6, 7], baseline: 6, hidden: [], charts: [] };
  const race = { kind: 'comparison', id: 5, name: 'July race', about: '2 evaluations' } as const;
  const calls = serve({
    'GET /projects/cards': { body: PROJECT },
    'GET /projects/cards/members': { body: [{ email: 'ana@bank.com', role: 'owner' }] },
    [`GET ${S}`]: {
      body: {
        open_links: true,
        shares: [
          { ...SHARE, ...race, number: 5, key: 'k5', is_open: true, is_behind: true },
          { ...SHARE, people: [person('leo@bank.com'), person('eva@bank.com')] },
        ],
      },
    },
    [`PATCH ${S}/5`]: { body: { ...SHARE, ...race, number: 5, is_open: true, settings } },
  });
  start('/p/cards?tab=people');
  const table = within(await screen.findByRole('table', { name: 'Shared with other people' }));
  expect(table.getByText('2 people')).toBeDefined();
  expect(table.getByText('Anyone with the link')).toBeDefined();

  await userEvent.click(table.getByRole('button', { name: 'Change who sees July race' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Share “July race”' }));
  expect(dialog.getByText('Only this comparison and its 2 evaluations.')).toBeDefined();
  await userEvent.click(dialog.getByRole('button', { name: 'Share the changes' }));
  await waitFor(() => expect(dialog.queryByText(/after sharing it/)).toBeNull());
  expect(changes(calls)).toEqual([['PATCH', `${S}/5`, { is_updated: true }]]);
});

// What the other person sees -----------------------------------------------------------

const THING = {
  kind: 'evaluation',
  id: 7,
  model: null,
  view: {},
  name: 'August 2026',
  shared_by: 'ana@bank.com',
  email: null,
};
const READER = { ...PROJECT, key: 'shared', name: '', role: 'viewer', created_by: '' };
const sharedReport = {
  'GET /shared': { body: THING },
  'GET /shared/project': { body: READER },
  'GET /shared/evaluations/7': { body: { ...EVALUATION, created_by: '' } },
};

it('opens a report without an account, and leads nowhere else', async () => {
  const calls = serve(sharedReport);
  start('/s/the-key');
  expect(await screen.findByRole('heading', { name: 'August 2026' })).toBeDefined();
  expect(screen.getByText('Shared by ana@bank.com')).toBeDefined();
  expect(screen.getByText('View only')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Print' })).toBeDefined();
  expect(screen.getByText(/v3 on august\.csv, started on 23 Dec/)).toBeDefined();

  // Neither the model nor the project can be reached, and the assistant is not here.
  const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  expect(links).toEqual(['#content', '/s/the-key/p/shared/evaluations/7']);
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  expect(screen.queryByRole('button', { name: /assistant/i })).toBeNull();
  for (const call of calls) {
    expect(call.method).toBe('GET');
    expect(call.url).toMatch(/^\/shared/);
    expect(call.headers).toEqual({ 'X-Nexus-Link': 'the-key' });
  }
});

it.each([
  '/p/shared/evaluations/8',
  '/p/shared',
  '/p/shared/models/default',
  '/p/shared/map',
  '/pipelines',
  '/p/cards',
])('does not open %s from the link of a report', async (path) => {
  const calls = serve(sharedReport);
  start(`/s/the-key${path}`);
  expect(await screen.findByText('This is not part of what was shared')).toBeDefined();
  expect(calls.map(({ url }) => url)).toEqual(['/shared']);
  await userEvent.click(screen.getByRole('link', { name: 'Go back to “August 2026”' }));
  expect(await screen.findByRole('heading', { name: 'August 2026' })).toBeDefined();
});

it('opens a model with its versions and evaluations, and a way back to it', async () => {
  serve({
    ...sharedReport,
    'GET /shared': {
      body: { ...THING, kind: 'model', id: null, model: 'default', name: 'Default' },
    },
    'GET /shared/models/default': { body: MODEL },
    'GET /shared/models/default/runs': { body: { connected: false, kpis: [], runs: [] } },
    'GET /shared/evaluations?model=default': { body: [{ ...EVALUATION, created_by: '' }] },
  });
  start('/s/the-key');
  await userEvent.click(await screen.findByRole('link', { name: 'August 2026' }));
  expect(await screen.findByText(/on august\.csv/)).toBeDefined();
  const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
  expect(trail.getAllByRole('listitem').map((step) => step.textContent)).toEqual([
    'Default',
    '/August 2026',
  ]);
  await userEvent.click(trail.getByRole('link', { name: 'Default' }));
  expect(await screen.findByRole('heading', { name: 'Default' })).toBeDefined();
  expect(screen.queryByRole('columnheader', { name: 'Added by' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Add version|New evaluation/ })).toBeNull();
});

it('opens a project without its pipelines, people and activity', async () => {
  serve({
    'GET /shared': { body: { ...THING, kind: 'project', id: null, name: 'Cards' } },
    'GET /shared/project': { body: { ...READER, name: 'Cards' } },
    'GET /shared/models': { body: [MODEL] },
  });
  start('/s/the-key/p/shared?tab=people');
  expect(await screen.findByRole('link', { name: 'Default' })).toBeDefined();
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
    'Models (1)',
    'Evaluations (2)',
    'Maps',
  ]);
});

it.each(['.', ',', ')', '%20', '%0A', '%C3%A9'])(
  'opens a link that was copied with %s at its end',
  async (extra) => {
    const calls = serve(sharedReport);
    start(`/s/the-key${extra}`);
    expect(await screen.findByRole('heading', { name: 'August 2026' })).toBeDefined();
    expect(calls[0].headers['X-Nexus-Link']).toBe('the-key');
  }
);

it.each([
  ['no-session', 401, 'Log in to see this'],
  ['not-for-you', 403, 'You cannot see this'],
  ['share-ended', 404, 'This is no longer shared'],
])('says what to do when it closes while someone looks: %s', async (code, status, title) => {
  logIn('leo@bank.com');
  const leo = { model: 'default', name: 'Default', email: 'leo@bank.com' };
  const shared = { ...THING, kind: 'model', id: null, ...leo };
  let isClosed = false;
  const unlessClosed = (body: unknown) => () =>
    isClosed ? refusal(status, code, 'It is closed.') : { body };
  serve({
    ...sharedReport,
    'GET /shared': unlessClosed(shared),
    'GET /shared/models/default': { body: MODEL },
    'GET /shared/models/default/runs': { body: { connected: false, kpis: [], runs: [] } },
    'GET /shared/evaluations?model=default': { body: [{ ...EVALUATION, created_by: '' }] },
    'GET /shared/evaluations/7': unlessClosed(EVALUATION),
  });
  start('/s/the-key');
  const report = await screen.findByRole('link', { name: 'August 2026' });
  isClosed = true;
  await userEvent.click(report);
  expect(await screen.findByText(title)).toBeDefined();
  expect(screen.queryAllByRole('button', { name: /^Log in/ })).toHaveLength(status === 404 ? 0 : 1);
  // The bar does not say that they are logged in when they are not.
  expect(screen.queryAllByText('leo@bank.com')).toHaveLength(status === 401 ? 0 : 1);
});

it('does not repeat that an evaluation failed, or send a visitor to MLflow', async () => {
  const failed = { ...EVALUATION, status: 'failed', report: null, error: null };
  serve({ ...sharedReport, 'GET /shared/evaluations/7': { body: failed } });
  start('/s/the-key');
  expect(await screen.findByText('This evaluation could not be completed.')).toBeDefined();
  cleanup();

  const settings = { evaluations: [7, 8], baseline: 7, hidden: [], charts: ['recipe'] };
  const measured = (id: number) => ({ ...EVALUATION, id, version: id - 5 });
  serve({
    'GET /shared': { body: { ...THING, kind: 'comparison', id: 5, name: 'July race' } },
    'GET /shared/project': { body: READER },
    'GET /shared/comparisons/5': { body: { id: 5, name: 'July race', settings } },
    'GET /shared/evaluations/7': { body: measured(7) },
    'GET /shared/evaluations/8': { body: measured(8) },
    'GET /shared/models/default/runs': { body: { connected: true, kpis: [], runs: [] } },
  });
  start('/s/the-key');
  expect(await screen.findByText(/Only the ones of the versions in this comparison/)).toBeDefined();
  expect(screen.queryByText(/MLflow/)).toBeNull();
});

it('keeps a log in that was made in another tab when the one of this tab ends', async () => {
  logIn('old@bank.com');
  const { answer, arrive } = later();
  serve({
    'GET /accounts/session': async () => {
      await answer;
      return { status: 401 };
    },
    'GET /projects': { body: [] },
  });
  start('/');
  const newer = JSON.stringify({ email: 'new@bank.com', token: 'new' });
  window.localStorage.setItem(ACCESS_SESSION_STORAGE_KEY, newer);
  arrive();
  expect(await screen.findByRole('button', { name: 'Create account' })).toBeDefined();
  expect(window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY)).toBe(newer);
});

it('asks who has to log in to do it, and then opens what was shared', async () => {
  const closed = { status: 401, body: { detail: { error: 'no-session', message: 'Log in.' } } };
  let isIn = false;
  serve({
    ...sharedReport,
    'GET /shared': () => (isIn ? { body: { ...THING, email: 'leo@bank.com' } } : closed),
    'POST /accounts/log-in': () => {
      isIn = true;
      return { body: { email: 'leo@bank.com', token: 'leo-token' } };
    },
  });
  start('/s/the-key');
  expect(await screen.findByText('Log in to see this')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText('Log in to see this')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.type(screen.getByLabelText('Email'), 'leo@bank.com');
  await userEvent.type(screen.getByLabelText('Password'), 'a-good-password');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect(await screen.findByRole('heading', { name: 'August 2026' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Shared with me' }).getAttribute('href')).toBe('/shared');
  expect(window.location.pathname).toBe('/s/the-key/p/shared/evaluations/7');
});

it('says so when it was shared with another email, or is no longer shared', async () => {
  logIn('eva@bank.com');
  const message = 'This was not shared with eva@bank.com. Ask whoever sent you the link.';
  const calls = serve({
    'GET /shared': { status: 403, body: { detail: { error: 'not-for-you', message } } },
    'POST /accounts/log-out': { status: 204 },
  });
  start('/s/the-key');
  expect(await screen.findByText(message)).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Log in with another email' }));
  expect(await screen.findByLabelText('Password')).toBeDefined();
  // Until they log in with it, they are still the one they were, and can go back.
  expect(window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY)).toContain('eva@bank.com');
  expect(changes(calls)).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText(message)).toBeDefined();
  cleanup();

  serve({ 'GET /shared': { status: 404, body: { detail: { error: 'share-ended' } } } });
  start('/s/the-key');
  expect(await screen.findByText('This is no longer shared')).toBeDefined();
});

it('lists what was shared with me, and counts what is new', async () => {
  logIn();
  const received = {
    key: 'k1',
    kind: 'evaluation',
    name: 'August 2026',
    about: 'Default, version 3',
    shared_by: 'leo@bank.com',
    shared_at: AT,
    is_new: true,
  };
  serve({
    'GET /shares': {
      body: [received, { ...received, key: 'k2', kind: 'project', about: '', is_new: false }],
    },
  });
  start('/shared');
  const [first, second] = within(
    await screen.findByRole('list', { name: 'Shared with me' })
  ).getAllByRole('link');
  expect(first.getAttribute('href')).toBe('/s/k1');
  expect(first.textContent).toContain('Report: Default, version 3. Shared by leo@bank.com');
  expect(first.textContent).toContain('New');
  expect(second.textContent).toContain('Project. Shared by leo@bank.com');
  expect(second.textContent).not.toContain('New');
  expect(screen.getByLabelText('1 new')).toBeDefined();
});

it('shares a map as the owner sees it now', async () => {
  logIn();
  const place = { code: '09', rows: 900, events: 90, few: false, average_score: 0.1, kpis: {} };
  const month = (id: number, from: string) => ({
    ...{
      id,
      name: from,
      version: 3,
      data_from: from,
      data_to: from.replace(/-01$/, '-31'),
      rows: 900,
      events: 90,
    },
    ...{ average_score: 0.1, kpis: {}, has_positions: false, checks: [], regions: [place] },
  });
  const tool = { id: 2, kind: 'country_map', name: 'Country', settings: { areas: [] } };
  const map = { ...SHARE, kind: 'map', id: 2, model: 'default', name: 'Country' };
  const calls = serve({
    'GET /projects/cards': { body: PROJECT },
    'GET /projects/cards/tools': { body: [tool] },
    'GET /projects/cards/models': { body: [MODEL] },
    'GET /projects/cards/models/default/places': {
      body: { kpis: [], evaluations: [month(1, '2026-07-01'), month(2, '2026-08-01')] },
    },
    [`GET ${S}`]: { body: { open_links: true, shares: [] } },
    [`POST ${S}`]: { body: map },
  });
  start('/p/cards?tab=map&month=2026-07&state=09');
  await userEvent.click(await screen.findByRole('button', { name: 'Share this map' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Share “Country”' }));
  expect(dialog.getByText('Only this map, with every month and version.')).toBeDefined();
  await userEvent.click(dialog.getByRole('button', { name: 'Copy link' }));
  await waitFor(() => expect(copied).toHaveBeenCalled());
  const [[, , body]] = changes(calls) as [[string, string, { view: Record<string, string> }]];
  expect(body).toMatchObject({ kind: 'map', id: 2, model: 'default' });
  expect(body.view).toMatchObject({ month: '2026-07', state: '09', version: '3' });
});
