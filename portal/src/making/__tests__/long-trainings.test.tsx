import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { closePage, LONG, MODEL, openPage, PAGE, PROJECT, RUN } from '../editor/__tests__/bench';
import { agoOf, factsOf, stateOf } from '../trainings/words';

import type { Training, TrainingDetail } from '../types';

vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn() } }));

const API = `/api/projects/${PROJECT}/models/${MODEL}`;
const EDITOR = `${PAGE}/editor`;
const START = `POST ${API}/trainings`;
const FACTS = ['Long training', 'Progress saved 4 min ago', 'It went on from its saved progress'];
const NOW = Date.parse('2026-12-28T02:04:30Z');
const ago = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();

afterEach(() => {
  cleanup();
  closePage();
});

const box = () => screen.findByRole<HTMLInputElement>('checkbox', { name: 'Long training' });
const noBox = () => expect(screen.queryByRole('checkbox', { name: 'Long training' })).toBeNull();
const train = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'Train again' }));
const row = async (name: string) => {
  const table = await screen.findByRole('table', { name: 'Trainings of this model' });
  return within(table)
    .getAllByRole('row')
    .find((one) => within(one).queryByText(name))!;
};

describe.each([
  ['the page of the model', PAGE],
  ['the editor', EDITOR],
])('in %s', (_, address) => {
  it('asks for a long training only when the person says it, and only once', async () => {
    const { sent } = openPage(address, {
      offersLong: true,
      answers: { [START]: { status: 201, body: RUN } },
    });
    const long = await box();
    expect(long.checked).toBe(false);
    const help = document.getElementById(long.getAttribute('aria-describedby')!);
    expect(help?.textContent).toBe(
      'It runs on its own machine, also at night and at weekends. ' +
        'That machine takes a few minutes to turn on.'
    );
    await userEvent.click(long);
    expect(long.checked).toBe(true);
    await train();
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ long: true }));
    await waitFor(() => expect(long.checked).toBe(false));
    await train();
    await waitFor(() =>
      expect(sent.filter((one) => one.path.endsWith('/trainings'))).toHaveLength(2)
    );
    expect(sent.at(-1)?.body).toBeUndefined();
  });

  it('keeps what was said when the training did not start', async () => {
    const message = 'There is no machine for long trainings now.';
    openPage(address, {
      offersLong: true,
      answers: { [START]: { status: 409, body: { detail: { error: 'no-long-place', message } } } },
    });
    await userEvent.click(await box());
    await train();
    expect(await screen.findByText(message)).toBeDefined();
    expect((await box()).checked).toBe(true);
  });

  it.each([undefined, false])('is as before when it is not offered (%s)', async (offersLong) => {
    const { sent } = openPage(address, {
      offersLong,
      answers: { [START]: { status: 201, body: RUN } },
    });
    await train();
    await waitFor(() => expect(sent.at(-1)?.path).toBe(`${API}/trainings`));
    expect(sent.at(-1)?.body).toBeUndefined();
    noBox();
  });

  it('is not for viewers', async () => {
    openPage(address, { offersLong: true, role: 'viewer' });
    await screen.findAllByText('Run 45');
    noBox();
  });
});

it('waits with the other buttons while something trains', async () => {
  openPage(PAGE, { offersLong: true, trainings: [{ ...LONG, saved_at: ago(4) }, RUN] });
  expect((await box()).disabled).toBe(true);
});

it('says in the list what each training waits for, and how its progress is', async () => {
  const waiting: TrainingDetail = { ...LONG, state: 'waiting', saved_at: null, resumed: 0 };
  openPage(PAGE, {
    trainings: [
      { ...LONG, saved_at: ago(4) },
      { ...waiting, key: '47', name: 'Run 47', waits_for: 'machine' },
      { ...waiting, key: '48', name: 'Run 48', waits_for: 'turn', long: false },
      RUN,
    ],
  });
  const going = within(await row('Run 46'));
  for (const fact of FACTS) expect(going.getByText(fact)).toBeDefined();
  expect((await row('Run 47')).textContent).toContain('Turning on its machineLong training');
  const turn = (await row('Run 48')).textContent;
  expect(turn).toContain('Waiting for other trainings');
  expect(turn).not.toContain('Long training');
  expect((await row('Run 45')).textContent).not.toMatch(/Long|Progress|saved/);
});

it('says the same beside the code, in Train and in Compare', async () => {
  openPage(`${EDITOR}?training=46`, { trainings: [{ ...LONG, saved_at: ago(4) }, RUN] });
  expect(await screen.findByRole('heading', { name: 'Run 46' })).toBeDefined();
  const panel = within(screen.getByRole('complementary', { name: 'Trainings' }));
  for (const fact of FACTS) expect(panel.getByText(fact)).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Compare' }));
  const compared = within(await row('Run 46'));
  for (const fact of FACTS) expect(compared.getByText(fact)).toBeDefined();
});

it('says beside the code, and in the folded bar, that the machine is turning on', async () => {
  const waiting: TrainingDetail = {
    ...{ ...LONG, state: 'waiting', points: [], saved_at: null, resumed: 0 },
    waits_for: 'machine',
  };
  openPage(`${EDITOR}?training=46`, { trainings: [waiting, RUN] });
  expect(await screen.findByText('Turning on its machine')).toBeDefined();
  expect(screen.queryByRole('region', { name: 'AUC in each epoch' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Fold the results away' }));
  const bar = within(screen.getByRole('group', { name: 'Results, folded' }));
  expect(bar.getByText('Turning on its machine')).toBeDefined();
});

it('has a word for each wait, and the usual one for an older API', () => {
  const word = (state: Training['state'], waits_for?: Training['waits_for']) =>
    stateOf({ state, waits_for }).word;
  expect(word('waiting', 'machine')).toBe('Turning on its machine');
  expect(word('waiting', 'turn')).toBe('Waiting for other trainings');
  expect(word('waiting', null)).toBe('Waiting');
  expect(word('waiting')).toBe('Waiting');
  // What it waited for no longer matters.
  expect(word('training', 'machine')).toBe('Training');
});

it('says how long ago', () => {
  const at = (mins: number) => agoOf(new Date(NOW - mins * 60_000).toISOString(), NOW);
  // The clock of the server can be a little ahead.
  expect([-1, 0, 1, 59, 60, 47 * 60, 48 * 60].map(at)).toEqual([
    ...['just now', 'just now', '1 min ago', '59 min ago', '1 h ago', '47 h ago', '2 days ago'],
  ]);
});

it('says only what is true of each training', () => {
  const facts = (more: Partial<Training>) => factsOf({ ...LONG, ...more }, NOW);
  expect(facts({})).toEqual(FACTS);
  expect(facts({ state: 'waiting' }).at(-1)).toBe('It will go on from its saved progress');
  expect(facts({ saved_at: null }).at(-1)).toBe('It started again after an interruption');
  expect(facts({ state: 'finished', resumed: 0 })).toEqual(['Long training']);
  // An older API sends none of the new fields.
  expect(factsOf({ state: 'training' }, NOW)).toEqual([]);
});
