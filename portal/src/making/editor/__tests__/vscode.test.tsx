import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { forgetKeepers } from '../keeper';
import { closePage, MODEL, NETWORK, openPage, PAGE, PROJECT, RUN } from './bench';

import type { TrainingDetail } from '../../types';

vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn() } }));

const EDITOR = `${PAGE}/editor`;
const API = `/api/projects/${PROJECT}/models/${MODEL}`;
const OPEN = `POST ${API}/vscode`;
const ENTRANCE = { address: 'http://localhost:5280/login?to=x', fields: { password: 'secret' } };
const OFF = { detail: { error: 'unavailable', message: 'VS Code is not on.' } };
const ON = { workspace: { has_vscode: true }, answers: { [OPEN]: { body: ENTRANCE } } };

const submitted = vi.fn();
beforeEach(() => {
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (
    this: HTMLFormElement
  ) {
    submitted(this.action, this.target, Object.fromEntries(new FormData(this)));
  });
});
afterEach(() => {
  cleanup();
  closePage();
  submitted.mockClear();
});

const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));
const simple = () => screen.findByRole('textbox', { name: /^Code of/ });

it('is VS Code, and goes in with a form, so the password is never in an address', async () => {
  openPage(EDITOR, ON);
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  const frame = screen.getByTitle<HTMLIFrameElement>('VS Code');
  expect(submitted).toHaveBeenCalledWith(ENTRANCE.address, frame.name, ENTRANCE.fields);
  expect(window.location.href).not.toContain('secret');
  expect(screen.queryByRole('textbox', { name: /^Code of/ })).toBeNull();
});

it('goes on from the address that VS Code had before', async () => {
  openPage(`${PAGE}/vscode?training=44`, ON);
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  expect(window.location.pathname + window.location.search).toBe(`${EDITOR}?training=44`);
  expect(await screen.findByRole('heading', { name: NETWORK.name })).toBeDefined();
});

it('trains and shows the results beside VS Code, which stays open', async () => {
  const going: TrainingDetail = {
    ...{ ...RUN, key: '46', name: 'Run 46', state: 'training', validation: {}, training: {} },
    log: ['epoch 1'],
  };
  const { sent } = openPage(EDITOR, {
    ...ON,
    answers: {
      ...ON.answers,
      [`POST ${API}/trainings`]: { body: going },
      [`GET ${API}/trainings/46`]: { body: going },
    },
  });
  const frame = await screen.findByTitle('VS Code');
  await press('Train again');
  expect(await screen.findByRole('heading', { name: 'Run 46' })).toBeDefined();
  expect(screen.getByRole('log').textContent).toBe('epoch 1');
  // Nexus asks VS Code to save by itself, so nothing else is sent.
  expect(sent.map((one) => one.path)).toEqual([`${API}/vscode`, `${API}/trainings`]);
  await press('Compare');
  await press('Fold the results away');
  await press('Version');
  expect(screen.getByTitle('VS Code')).toBe(frame);
  expect(submitted).toHaveBeenCalledTimes(1);
});

it('says why it did not train, when VS Code has something that is not saved', async () => {
  const message = 'a.py was changed in two places. Choose one first.';
  openPage(EDITOR, {
    ...ON,
    answers: {
      ...ON.answers,
      [`POST ${API}/trainings`]: { status: 409, body: { detail: { error: 'not-saved', message } } },
    },
  });
  await press('Train again');
  expect(await screen.findByText(message)).toBeDefined();
});

it('folds the results in a thin bar, and remembers it', async () => {
  openPage(EDITOR, ON);
  expect(await screen.findByRole('heading', { name: 'Run 45' })).toBeDefined();
  await press('Fold the results away');
  expect(screen.queryByRole('heading', { name: 'Run 45' })).toBeNull();
  const bar = within(screen.getByRole('group', { name: 'Results, folded' }));
  expect(bar.getByText('81.6%')).toBeDefined();
  // The keyboard goes on from there, and not from the top of the page.
  expect(document.activeElement).toBe(bar.getByRole('button', { name: 'Open the results' }));
  cleanup();
  openPage(EDITOR, ON);
  await press('Open the results');
  expect(await screen.findByRole('heading', { name: 'Run 45' })).toBeDefined();
  await press('Fold the results away');
  await press('Compare');
  expect(window.location.search).toContain('panel=compare');
  expect(screen.getByRole('button', { name: 'Fold the results away' })).toBeDefined();
});

it('gives the simple editor when VS Code is off, says so, and tries again', async () => {
  let isOn = false;
  openPage(EDITOR, {
    ...ON,
    answers: { [OPEN]: () => (isOn ? { body: ENTRANCE } : { status: 503, body: OFF }) },
  });
  expect(await simple()).toBeDefined();
  expect(screen.getByText(/VS Code does not answer/)).toBeDefined();
  await press('Try again');
  expect(await simple()).toBeDefined();
  isOn = true;
  await press('Try again');
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/VS Code does not answer/)).toBeNull();
});

it('does not hide any other problem behind the simple editor', async () => {
  const body = { detail: { error: 'not-allowed', message: 'You can no longer change this.' } };
  openPage(EDITOR, { ...ON, answers: { [OPEN]: { status: 403, body } } });
  expect(await screen.findByText('You can no longer change this.')).toBeDefined();
  await press('Use the simple editor');
  expect(await simple()).toBeDefined();
});

it('never opens for a viewer, nor where there is none', async () => {
  const { sent } = openPage(EDITOR, { ...ON, role: 'viewer' });
  expect(await simple()).toBeDefined();
  expect(screen.getByText(/You can read these files/)).toBeDefined();
  expect(sent).toEqual([]);
  cleanup();
  closePage();
  openPage(EDITOR);
  expect(await simple()).toBeDefined();
  expect(screen.queryByTitle('VS Code')).toBeNull();
  expect(screen.queryByText(/VS Code/)).toBeNull();
});

it('opens the code of a training, says it once, and can go back', async () => {
  const { sent } = openPage(PAGE, {
    ...ON,
    answers: {
      ...ON.answers,
      [`POST ${API}/trainings/45/open-code`]: { body: { exists: true, undo: 'before' } },
    },
  });
  await userEvent.click((await screen.findAllByRole('button', { name: 'Open code' }))[0]);
  expect(await screen.findByText(/These are the files of Run 45/)).toBeDefined();
  expect(window.history.state).toMatchObject({ usr: null });
  await press('Undo');
  await waitFor(() => expect(sent.at(-1)?.body).toEqual({ code: 'before' }));
  await waitFor(() => expect(screen.queryByText(/These are the files/)).toBeNull());
});

it('says which file trains after choosing another kind of model, with a way back', async () => {
  openPage(EDITOR, {
    ...ON,
    answers: {
      ...ON.answers,
      [`POST ${API}/workspace/kind`]: {
        body: { exists: true, train_file: 'training/network.py', undo: 'trees' },
      },
    },
  });
  await press('Neural network');
  expect(await screen.findByText(/nexus.yaml now trains training\/network.py/)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDefined();
});

const FOLDED = 'nexus.editor.results-folded';
const PLACE = `GET ${ENTRANCE.address}`;

it('loses nothing of the results when they are folded', async () => {
  openPage(`${EDITOR}?training=45&panel=version`, ON);
  await userEvent.type(await screen.findByLabelText('What changed'), 'Smaller trees');
  await press('Fold the results away');
  await press('Open the results');
  expect(screen.getByLabelText<HTMLInputElement>('What changed').value).toBe('Smaller trees');

  await press('Compare');
  const pressed = () =>
    screen.getAllByRole('button', { name: /Run 4/ }).map((one) => one.getAttribute('aria-pressed'));
  await userEvent.click((await screen.findAllByRole('button', { name: /Run 4/ }))[0]);
  const chosen = pressed();
  expect(chosen).toContain('false');
  await press('Fold the results away');
  await press('Open the results');
  expect(pressed()).toEqual(chosen);
});

it('opens the panel that another page asks for, also when it was left folded', async () => {
  window.localStorage.setItem(FOLDED, 'yes');
  openPage(PAGE, ON);
  await userEvent.click((await screen.findAllByRole('button', { name: 'Make version' }))[0]);
  expect(await screen.findByLabelText('What changed')).toBeDefined();
  await press('Fold the results away');
  // So after a reload it is still folded.
  expect(window.location.search).toBe('?training=45');
  await press('Open the results');
  expect(screen.getByLabelText('What changed')).toBeDefined();
});

it('says why it cannot train and that a training failed, also when folded', async () => {
  window.localStorage.setItem(FOLDED, 'yes');
  openPage(EDITOR, {
    ...ON,
    workspace: { has_vscode: true, why_not: 'Prepare its training set first.' },
    trainings: [{ ...RUN, state: 'failed', problem: 'No memory.', validation: {}, points: [] }],
  });
  expect(await screen.findByText(/Prepare its training set first/)).toBeDefined();
  const bar = within(screen.getByRole('group', { name: 'Results, folded' }));
  expect(await bar.findByText('Failed')).toBeDefined();
});

it('does not bring back who left while the training was starting', async () => {
  let begin: () => void = () => undefined;
  const begun = new Promise<void>((done) => (begin = done));
  openPage(EDITOR, { ...ON, answers: { ...ON.answers, [`POST ${API}/trainings`]: { body: RUN } } });
  await screen.findByRole('heading', { name: 'Run 45' });
  const real = window.fetch;
  let isAnswered = false;
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const isTraining = init?.method === 'POST' && path.endsWith('/trainings');
    if (isTraining) await begun;
    const answer = await real(path, init);
    isAnswered ||= isTraining;
    return answer;
  });
  await press('Train again');
  await userEvent.click(screen.getByRole('link', { name: 'Card default' }));
  await waitFor(() => expect(window.location.pathname).toBe(PAGE));
  begin();
  await waitFor(() => expect(isAnswered).toBe(true));
  await new Promise((done) => setTimeout(done, 50));
  expect(window.location.pathname).toBe(PAGE);
});

it('says when the browser cannot reach VS Code, instead of a broken frame', async () => {
  let isStopped = true;
  const place = () => {
    if (isStopped) throw new TypeError('Failed to fetch');
    return { body: null };
  };
  openPage(EDITOR, { ...ON, answers: { ...ON.answers, [PLACE]: place } });
  expect((await screen.findByRole('alert')).textContent).toContain('cannot reach VS Code');
  expect(submitted).not.toHaveBeenCalled();
  isStopped = false;
  await press('Try again');
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('lets the person choose the simple editor, and go back', async () => {
  openPage(EDITOR, ON);
  await press('Change to the simple editor');
  expect(await simple()).toBeDefined();
  expect(screen.queryByText(/does not answer/)).toBeNull();
  await press('Open VS Code');
  expect(await screen.findByTitle('VS Code')).toBeDefined();
});

it('never leaves out of sight what the simple editor could not save', async () => {
  const taken = { detail: { error: 'changed', message: 'Someone saved it.' } };
  const answers = { ...ON.answers, [`PUT ${API}/workspace/file`]: { status: 409, body: taken } };
  openPage(EDITOR, { ...ON, answers });
  await press('Change to the simple editor');
  const view = EditorView.findFromDOM(await simple())!;
  view.dispatch({ changes: { from: 0, insert: '# mine\n' } });
  await press('Open VS Code');
  expect(await screen.findByText(/Someone else changed this file too/)).toBeDefined();
  expect(screen.getByText(/Some text is not saved yet/)).toBeDefined();
  expect(screen.queryByTitle('VS Code')).toBeNull();

  // Another day, VS Code opens first.
  cleanup();
  forgetKeepers();
  openPage(EDITOR, { ...ON, answers });
  expect(await screen.findByText(/is not saved: training\/trees.py/)).toBeDefined();
  await press('Look at it');
  expect((await simple()).textContent).toContain('# mine');
});

it('asks how the files are only while VS Code is open', async () => {
  const asked = async (role: string) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    openPage(EDITOR, { ...ON, role });
    await (role === 'viewer' ? simple() : screen.findByTitle('VS Code'));
    await vi.advanceTimersByTimeAsync(8000);
    const calls = vi.mocked(window.fetch).mock.calls.map(([path]) => path);
    cleanup();
    closePage();
    return calls.filter((path) => path === `${API}/workspace/state`).length;
  };
  expect(await asked('editor')).toBeGreaterThan(2);
  expect(await asked('viewer')).toBe(1);
});

/** Presses Train and waits; the test says when the API answers. */
async function trainSlowly() {
  let answer: () => void = () => undefined;
  const answered = new Promise<void>((done) => (answer = done));
  const real = window.fetch;
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST' && path.endsWith('/trainings')) await answered;
    return real(path, init);
  });
  await press('Train again');
  return answer;
}
const TRAINS = {
  ...ON,
  answers: { ...ON.answers, [`POST ${API}/trainings`]: { body: { ...RUN, key: '44' } } },
};

it('leaves the keyboard in the code when a training opens the results', async () => {
  window.localStorage.setItem(FOLDED, 'yes');
  openPage(EDITOR, TRAINS);
  const frame = await screen.findByTitle('VS Code');
  const answer = await trainSlowly();
  frame.tabIndex = 0;
  frame.focus();
  answer();
  expect(await screen.findByRole('button', { name: 'Fold the results away' })).toBeDefined();
  expect(document.activeElement).toBe(frame);
});

it('leaves the results folded for who folded them while the training was starting', async () => {
  openPage(EDITOR, TRAINS);
  await screen.findByTitle('VS Code');
  const answer = await trainSlowly();
  await press('Fold the results away');
  answer();
  await waitFor(() => expect(window.location.search).toBe('?training=44'));
  expect(screen.getByRole('group', { name: 'Results, folded' })).toBeDefined();
});

it('gives the way out again when the second try is slow too', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  openPage(EDITOR, ON);
  const real = window.fetch;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) =>
    path === ENTRANCE.address ? new Promise(() => undefined) : real(path, init)
  );
  await screen.findByTitle('VS Code');
  for (let time = 0; time < 2; time++) {
    expect(screen.queryByText(/taking long/)).toBeNull();
    await vi.advanceTimersByTimeAsync(26_000);
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
  }
});

it('stops saying that text is not saved once it is', async () => {
  const name = `nexus.unsaved.lucia@nexus.example.${PROJECT}.${MODEL}`;
  window.localStorage.setItem(name, JSON.stringify([{ path: 'a.py', text: 'x', version: 1 }]));
  openPage(EDITOR, ON);
  expect(await screen.findByText(/is not saved: a.py/)).toBeDefined();
  window.localStorage.removeItem(name);
  await waitFor(() => expect(screen.queryByText(/is not saved/)).toBeNull(), { timeout: 4000 });
});

const ORIGIN = 'http://localhost:5280';
const theFrame = () => screen.getByTitle<HTMLIFrameElement>('VS Code');
const says = (data: unknown, origin = ORIGIN, source = theFrame().contentWindow) =>
  act(() => void window.dispatchEvent(new MessageEvent('message', { data, origin, source })));
const LEFT = [{ path: 'training/trees.py', text: 'typed during the cut', seen: 7 }];
const GONE = { event: 'nexus.gone', unsaved: LEFT };

it('lets VS Code use the clipboard, by its address', async () => {
  openPage(EDITOR, ON);
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  expect(theFrame().allow.split('; ')).toEqual([
    `clipboard-read ${ORIGIN}`,
    `clipboard-write ${ORIGIN}`,
    `fullscreen ${ORIGIN}`,
  ]);
});

it('opens again by itself when its server starts again, with what was not saved', async () => {
  let downs = 0;
  const { sent } = openPage(EDITOR, {
    ...ON,
    answers: { [OPEN]: () => (downs-- > 0 ? { status: 503, body: OFF } : { body: ENTRANCE }) },
  });
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  fireEvent.load(theFrame());
  const before = theFrame();
  // Only that frame, from its address, can say it.
  says(GONE, 'http://localhost:9999');
  says(GONE, ORIGIN, window);
  says({ event: 'other' });
  expect(theFrame()).toBe(before);
  downs = 1;
  says(GONE);
  expect(await screen.findByText(/It is opening again/)).toBeDefined();
  expect(theFrame()).not.toBe(before);
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(2), { timeout: 10_000 });
  expect(sent.map((one) => one.body?.unsaved)).toEqual([[], LEFT, LEFT]);
  fireEvent.load(theFrame());
  expect(screen.queryByText(/It is opening again/)).toBeNull();
  expect(screen.queryByText(/VS Code does not answer/)).toBeNull();
});

it('keeps what was not saved when VS Code does not come back', async () => {
  let isOn = true;
  const refused = { detail: { error: 'x', message: 'It broke.' } };
  const { sent } = openPage(EDITOR, {
    ...ON,
    answers: { [OPEN]: () => (isOn ? { body: ENTRANCE } : { status: 500, body: refused }) },
  });
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  fireEvent.load(theFrame());
  isOn = false;
  says(GONE);
  const alert = await screen.findByText(/is only in this page/, {}, { timeout: 10_000 });
  expect(alert.textContent).toContain('training/trees.py');
  expect(screen.queryByRole('button', { name: 'Use the simple editor' })).toBeNull();
  isOn = true;
  await press('Try again');
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(2));
  expect(sent.at(-1)?.body).toEqual({ unsaved: LEFT });
});

it('gives the keyboard back to who writes in Nexus, and not to who went to VS Code', async () => {
  openPage(EDITOR, ON);
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  const field = document.body.appendChild(document.createElement('textarea'));
  const taken = async () => {
    theFrame().focus();
    fireEvent.blur(window);
    await act(() => new Promise((go) => setTimeout(go, 20)));
    return document.activeElement;
  };
  try {
    field.focus();
    expect(await taken()).toBe(field);
    // With the mouse over VS Code, but writing at this moment.
    fireEvent.pointerOver(theFrame());
    fireEvent.keyDown(field, { key: 'a' });
    expect(await taken()).toBe(field);
    fireEvent.pointerOver(field);
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(await taken()).toBe(theFrame());
    expect(await taken()).toBe(theFrame());
  } finally {
    field.remove();
  }
});

it('never leaves VS Code closed to who goes there', async () => {
  openPage(EDITOR, ON);
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  const field = document.body.appendChild(document.createElement('textarea'));
  const frame = theFrame();
  try {
    act(() => field.focus());
    expect(frame.inert).toBe(true); // so it cannot take the keyboard
    fireEvent.pointerMove(field);
    expect(frame.inert).toBe(true);
    fireEvent.pointerMove(frame.parentElement!); // what the mouse finds while it is closed
    expect(frame.inert).toBe(false);
    act(() => (field.blur(), field.focus()));
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(frame.inert).toBe(false);
    act(() => (field.blur(), field.focus()));
    fireEvent.pointerDown(document.body);
    expect(frame.inert).toBe(false);
  } finally {
    field.remove();
  }
});
