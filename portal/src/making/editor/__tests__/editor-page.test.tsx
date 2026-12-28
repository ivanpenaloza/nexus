import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { closePage, MODEL, openPage, PAGE, PROJECT, RUN, TREES } from './bench';

import type { TrainingDetail } from '../../types';

vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn() } }));

const EDITOR = `${PAGE}/editor`;
const API = `/api/projects/${PROJECT}/models/${MODEL}`;

afterEach(() => {
  cleanup();
  closePage();
});

const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

it('makes a version with its limits, and asks an owner to approve it', async () => {
  const made: TrainingDetail = {
    ...RUN,
    version: 4,
    making: {
      state: 'done',
      steps: [{ name: 'Check the limits', state: 'done' }],
      results: [
        {
          ...{ name: 'auc', label: 'AUC', value: 0.8013, unit: 'ratio' },
          limit: 'at least 75.0%',
          passed: true,
        },
        {
          ...{ name: 'ks', label: 'KS', value: 0.31, unit: 'ratio' },
          limit: 'at least 35.0%',
          passed: false,
        },
      ],
      version: 4,
      evaluation: 12,
      problem: null,
    },
  };
  let detail: TrainingDetail = RUN;
  const { sent } = openPage(`${EDITOR}?training=45&panel=version`, {
    answers: {
      [`GET ${API}/trainings/45`]: () => ({ body: detail }),
      [`POST ${API}/trainings/45/version`]: () => ({ body: (detail = made) }),
      [`GET ${API}/production`]: {
        body: { scorings: [], versions: [{ version: 4, stage: 'development', asked: null }] },
      },
      [`POST ${API}/versions/4/ask`]: { body: {} },
    },
  });
  await userEvent.type(await screen.findByLabelText('What changed'), 'Smaller trees');
  await press('Make the version');
  expect(await screen.findByRole('heading', { name: 'Version 4' })).toBeDefined();
  expect(sent.at(-1)?.body).toEqual({ notes: 'Smaller trees' });
  expect(screen.getByText('80.1%')).toBeDefined();
  expect(screen.getByText('Limit: at least 35.0%')).toBeDefined();
  expect(screen.getByText('Outside the limits')).toBeDefined();
  await userEvent.click(await screen.findByRole('button', { name: 'Send to be approved' }));
  await waitFor(() => expect(sent.at(-1)?.body).toEqual({ owner: 'raul@nexus.example' }));
});

it('lets viewers read every file, and change nothing', async () => {
  const { sent } = openPage(EDITOR, { role: 'viewer', trainings: [{ ...RUN, log: [] }] });
  const text = (path: string) => screen.findByRole('region', { name: `Text of ${path}` });
  // First the file that trains, as it is written, with the number of each line.
  expect((await text('training/trees.py')).textContent).toBe(`1\n2${TREES.trimEnd()}`);
  expect(screen.getByText(/You can read these files/)).toBeDefined();
  const list = within(screen.getByRole('navigation', { name: 'Files of the model' }));
  await userEvent.click(list.getByRole('button', { name: 'nexus.yaml' }));
  expect((await text('nexus.yaml')).textContent).toContain('model: card-default');
  await userEvent.click(list.getByRole('button', { name: 'training' }));
  expect(list.queryByRole('button', { name: 'trees.py' })).toBeNull();
  expect((await text('nexus.yaml')).textContent).toContain('model: card-default');

  expect(
    await screen.findByText('Only editors and owners see what the code writes.')
  ).toBeDefined();
  expect(await screen.findByRole('heading', { name: 'Run 45' })).toBeDefined();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByTitle('VS Code')).toBeNull();
  expect(sent).toEqual([]);
  for (const name of [/^Train/, 'Neural network', 'Make a version', 'Stop']) {
    const found = screen.queryAllByRole('button', { name });
    expect(found.filter((one) => one.getAttribute('aria-pressed') === null)).toEqual([]);
  }
});

it('says why it cannot train', async () => {
  openPage(EDITOR, {
    workspace: { why_not: 'Prepare its training set first, in Data and features.' },
    trainings: [],
  });
  expect(await screen.findByText(/It cannot train now. Prepare its training set/)).toBeDefined();
  // One changes the panel, the other trains.
  const [train] = screen
    .getAllByRole('button', { name: 'Train' })
    .filter((one) => !one.hasAttribute('aria-pressed'));
  expect(train).toHaveProperty('disabled', true);
});
