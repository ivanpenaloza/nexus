import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { afterEach, expect, it, vi } from 'vitest';

import { closePage, MODEL, openPage, PAGE, PROJECT, RUN, TREES } from './bench';

import type { TrainingDetail } from '../../types';

vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn() } }));

const EDITOR = `${PAGE}/editor`;
const API = `/api/projects/${PROJECT}/models/${MODEL}`;
const SAVE = `${API}/workspace/file`;

afterEach(() => {
  cleanup();
  closePage();
});

const code = (path: string) => screen.findByRole('textbox', { name: `Code of ${path}` });
const tree = () => screen.getByRole('navigation', { name: 'Files of the model' });
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

/** What a person does with the keyboard, which this browser without a screen cannot. */
async function write(path: string, text: string) {
  const view = EditorView.findFromDOM(await code(path));
  view!.dispatch({ changes: { from: 0, to: view!.state.doc.length, insert: text } });
}

it('opens the file that trains, and saves what is written by itself', async () => {
  const { sent } = openPage(EDITOR);
  expect((await code('training/trees.py')).textContent).toContain('def train');
  await write('training/trees.py', 'def train(): ...');
  expect(await screen.findByText('Saving')).toBeDefined();
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000 });
  expect(sent[0]).toEqual({
    method: 'PUT',
    path: SAVE,
    body: { path: 'training/trees.py', text: 'def train(): ...', version: 1 },
  });
  expect(await screen.findByText(/^Saved at/)).toBeDefined();
});

it('saves before it trains, and shows the training that begins', async () => {
  const going: TrainingDetail = {
    ...{ ...RUN, key: '46', name: 'Run 46', state: 'training', validation: {}, training: {} },
    log: ['epoch 1'],
  };
  const { sent } = openPage(EDITOR, {
    answers: {
      [`POST ${API}/trainings`]: { body: going },
      [`GET ${API}/trainings/46`]: { body: going },
    },
  });
  await write('training/trees.py', 'new code');
  await press('Train again');
  expect(await screen.findByRole('heading', { name: 'Run 46' })).toBeDefined();
  expect(sent.map((one) => one.path)).toEqual([SAVE, `${API}/trainings`]);
  expect(window.location.search).toContain('training=46');
  expect(screen.getByRole('log').textContent).toBe('epoch 1');
  // The last value of the curve, while it has no final one.
  expect(screen.getByText('81.6%')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Train again' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: 'Stop' })).toBeDefined();
});

it('does not train with text that is not saved, and asks which one stays', async () => {
  let isTaken = true;
  const { sent, change } = openPage(EDITOR, {
    answers: {
      [`PUT ${SAVE}`]: (body) =>
        isTaken
          ? { status: 409, body: { detail: { error: 'changed', message: 'Someone changed it.' } } }
          : { body: { ...body, version: 8, kind: 'trees', train_file: null, why_not: null } },
    },
  });
  await write('training/trees.py', 'mine');
  await press('Train again');
  expect(await screen.findByText(/Someone else changed this file too/)).toBeDefined();
  expect(sent.some((one) => one.path.endsWith('/trainings'))).toBe(false);
  expect((await code('training/trees.py')).textContent).toBe('mine');

  isTaken = false;
  change({ files: [{ path: 'training/trees.py', text: 'theirs', version: 7 }] });
  await press('Keep mine');
  await waitFor(() => expect(sent.at(-1)?.body).toMatchObject({ text: 'mine', version: 7 }));
  await waitFor(() => expect(screen.queryByText(/Someone else changed/)).toBeNull());
});

it('creates files and folders, moves them, and brings back what was deleted', async () => {
  const { sent } = openPage(EDITOR);
  await code('training/trees.py');
  await press('New file');
  const name = screen.getByRole('textbox', { name: 'New file in training' });
  await userEvent.type(name, 'trees.py{Enter}');
  expect(screen.getByText('That name is already used here.')).toBeDefined();
  await userEvent.clear(name);
  await userEvent.type(name, 'rules.py{Enter}');
  expect(await code('training/rules.py')).toBeDefined();
  expect(sent.at(-1)?.body).toEqual({ path: 'training/rules.py', text: '', version: null });

  await press('Rename or move');
  const place = screen.getByRole('textbox', { name: 'New name or place of rules.py' });
  await userEvent.clear(place);
  await userEvent.type(place, 'data/rules.py{Enter}');
  expect(await code('data/rules.py')).toBeDefined();
  expect(sent.at(-1)?.body).toEqual({ path: 'training/rules.py', to: 'data/rules.py' });

  await userEvent.click(within(tree()).getByRole('button', { name: 'trees.py' }));
  await press('Delete');
  expect(await screen.findByText(/trees.py was deleted/)).toBeDefined();
  expect(within(tree()).queryByRole('button', { name: 'trees.py' })).toBeNull();
  await press('Undo');
  expect(await within(tree()).findByRole('button', { name: 'trees.py' })).toBeDefined();
  expect(sent.at(-1)?.body).toEqual({ code: 'before-this' });
});

it('changes between trees and a neural network, and closes and opens files', async () => {
  const { sent } = openPage(EDITOR);
  await code('training/trees.py');
  await press('Neural network');
  expect(await code('training/network.py')).toBeDefined();
  expect(sent.at(-1)?.body).toEqual({ kind: 'network' });
  await press('Close training/network.py');
  expect((await code('training/trees.py')).textContent).toContain(TREES.split('\n')[0]);
  await press('Close training/trees.py');
  expect(screen.getByText('Press a file to open it.')).toBeDefined();
});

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

it('lets viewers look, and change nothing', async () => {
  openPage(EDITOR, { role: 'viewer', trainings: [{ ...RUN, log: [] }] });
  const text = await code('training/trees.py');
  expect(EditorView.findFromDOM(text)?.state.readOnly).toBe(true);
  expect(
    await screen.findByText('Only editors and owners see what the code writes.')
  ).toBeDefined();
  expect(await screen.findByRole('heading', { name: 'Run 45' })).toBeDefined();
  for (const name of ['New file', 'Delete', /^Train/, 'Neural network', 'Make a version', 'Stop']) {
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
