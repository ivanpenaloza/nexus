import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { SERIES } from '../../theme/chart-colors';
import { closePage, MODEL, OLD, openPage, PAGE, PROJECT, RUN } from '../editor/__tests__/bench';
import { placeAll } from '../trainings/chosen';
import { startOfBars } from '../trainings/compare-parts';
import { whenOf } from '../trainings/words';

const plotly = vi.hoisted(() => ({ react: vi.fn(), purge: vi.fn() }));
vi.mock('plotly.js-dist-min', () => ({ default: plotly }));

const API = `/api/projects/${PROJECT}/models/${MODEL}`;

afterEach(() => {
  cleanup();
  closePage();
  plotly.react.mockClear();
});

const table = () => screen.findByRole('table', { name: 'Trainings of this model' });
const rowOf = async (name: string) =>
  within(await table())
    .getAllByRole('row')
    .find((row) => within(row).queryByText(name))!;
const lines = () => {
  const drawn = plotly.react.mock.calls.at(-1)?.[1] as { name: string; line: { color: string } }[];
  return drawn?.map(({ name, line }) => [name, line.color]);
};

it('lists the trainings with their results and settings, and draws the newest', async () => {
  openPage(PAGE, { others: [OLD] });
  const row = await rowOf('Run 45');
  for (const text of ['Trees, depth 3', '81.6%', '0.267', '0.064']) {
    expect(within(row).getByText(text)).toBeDefined();
  }
  expect(screen.getByText(/Training data: 4,800 records. Validation data: 1,200/)).toBeDefined();
  await waitFor(() =>
    expect(lines()).toEqual([
      ['Run 45', SERIES[0]],
      ['Run 44', SERIES[1]],
    ])
  );
  const settings = await screen.findByRole('table', { name: 'Settings of the trainings' });
  expect(settings.textContent).toContain('Hidden layersNot used32, 16');
  const recipe = screen.getByRole('link', { name: /Find a good recipe/ });
  expect(recipe.getAttribute('href')).toBe(`${PAGE}/runs`);
});

it('keeps the colour of each training when another one leaves', async () => {
  openPage(PAGE);
  await waitFor(() => expect(lines()).toHaveLength(2));
  await userEvent.click(screen.getByRole('button', { name: 'Compare Run 45' }));
  await waitFor(() => expect(lines()).toEqual([['Run 44', SERIES[1]]]));
});

it('opens the code of a training, and says whose it is', async () => {
  const { sent } = openPage(PAGE, {
    others: [OLD],
    answers: {
      [`POST ${API}/trainings/44/open-code`]: {
        body: {
          ...{ exists: true, kind: 'network', train_file: 'training/network.py' },
          files: [{ path: 'nexus.yaml', text: 'train: training/network.py', version: 2 }],
          ...{ folders: [], training_set: null, why_not: null, libraries: [], undo: 'mine' },
        },
      },
    },
  });
  expect(within(await rowOf('Run 3')).queryByRole('button', { name: 'Open code' })).toBeNull();
  await userEvent.click(within(await rowOf('Run 44')).getByRole('button', { name: 'Open code' }));
  expect(await screen.findByText(/These are the files of Run 44/)).toBeDefined();
  expect(sent.map((one) => one.path)).toEqual([`${API}/trainings/44/open-code`, `${API}/vscode`]);
  expect(window.location.pathname).toBe(`${PAGE}/editor`);
});

it('takes a training to where a version is made', async () => {
  openPage(PAGE, { others: [OLD] });
  const old = within(await rowOf('Run 3')).getByRole('button', { name: 'Make version' });
  expect(old).toHaveProperty('disabled', true);
  await userEvent.click(
    within(await rowOf('Run 45')).getByRole('button', { name: 'Make version' })
  );
  expect(await screen.findByLabelText('What changed')).toBeDefined();
  expect(window.location.search).toBe('?training=45&panel=version');
});

it('trains from the list, and creates the files of a model that has none', async () => {
  const { sent } = openPage(PAGE, {
    answers: { [`POST ${API}/trainings`]: { body: { ...RUN, key: '46' } } },
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Train again' }));
  await waitFor(() => expect(sent.at(-1)?.path).toBe(`${API}/trainings`));
  cleanup();
  closePage();

  const empty = openPage(PAGE, {
    workspace: { exists: false, files: [] },
    trainings: [],
    answers: { [`POST ${API}/workspace`]: () => empty.change({ exists: true }) },
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Create the files' }));
  expect(await screen.findByTitle('VS Code')).toBeDefined();
});

it('shows viewers the results without the buttons', async () => {
  openPage(PAGE, { role: 'viewer' });
  await table();
  expect(screen.getByRole('button', { name: 'See the files' })).toBeDefined();
  expect(screen.queryByRole('button', { name: /Train|Make version|Open code/ })).toBeNull();
});

it('gives free colours to new ones, starts the bars near, and says when', () => {
  expect(placeAll(['a', 'b', 'c'], ['d', 'a', 'c'])).toEqual(['a', 'd', 'c']);
  expect(startOfBars([0.804, 0.816])).toBeCloseTo(0.75);
  expect(startOfBars([0.02])).toBe(0);
  const now = Date.parse('2026-12-27T18:00:00Z');
  expect(whenOf('2026-12-27T17:59:30Z', now)).toBe('Just now');
  expect(whenOf('2026-12-26T18:00:00Z', now)).toBe('Yesterday, 12:00');
  expect(whenOf(null, now)).toBe('—');
});
