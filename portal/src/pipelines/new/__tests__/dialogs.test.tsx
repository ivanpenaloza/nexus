import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { answer, CHOICES, DAILY, PIPELINES, PROJECT } from '../../__tests__/samples';

import type { Pipeline, PipelineChoices } from '../../types';

function stubApi(changed: { daily?: Pipeline; choices?: PipelineChoices } = {}) {
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const isRead = (init?.method ?? 'GET') === 'GET';
      if (!isRead) sent.push({ path: url, body: JSON.parse(String(init?.body)) as unknown });
      let body = isRead ? (answer(url) ?? {}) : DAILY;
      if (url === '/api/pipelines' && changed.daily)
        body = { ...PIPELINES, pipelines: [changed.daily] };
      if (url.endsWith('/pipeline-choices') && changed.choices) body = changed.choices;
      return Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(body) });
    })
  );
  return sent;
}

async function openAt(address: string, button: RegExp) {
  window.history.pushState({}, '', address);
  render(<App />);
  await userEvent.click((await screen.findAllByRole('button', { name: button }))[0]);
  return within(await screen.findByRole('dialog'));
}
const type = async (field: HTMLElement, text: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, text);
};
async function pick(dialog: ReturnType<typeof within>, label: string, option: string) {
  await userEvent.click(dialog.getByLabelText(label));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

beforeEach(() => {
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'lucia@nexus.example', token: 'token' })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

it('changes the time of a pipeline, from the one it has', async () => {
  const sent = stubApi();
  const dialog = await openAt('/schedules', /^Change time of Card default daily/);
  const save = dialog.getByRole('button', { name: 'Change time' });
  const at = dialog.getByLabelText('Starts at');
  expect(at.getAttribute('value')).toBe('09:00');
  expect(save.hasAttribute('disabled')).toBe(true);
  expect(dialog.getByText(/makes version 2 .* The run that is going ends as it was/)).toBeDefined();

  await type(at, '10:15');
  expect(dialog.getByText('It must finish after it starts, on the same day.')).toBeDefined();
  await type(dialog.getByLabelText('Must finish by (optional)'), '11:00');
  await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
  await userEvent.click(save);
  await waitFor(() =>
    expect(sent).toEqual([
      {
        path: `/api/projects/${PROJECT}/pipelines/${DAILY.key}/schedule`,
        body: { schedule: '15 10 * * *', finish_by: '11:00' },
      },
    ])
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('edits as text what the simple choices cannot say', async () => {
  stubApi({ daily: { ...DAILY, schedule: '*/15 8-18 * * 1-5' } });
  const dialog = await openAt('/schedules', /^Change time of/);
  expect(dialog.getByLabelText('Expression').getAttribute('value')).toBe('*/15 8-18 * * 1-5');
});

it('creates a pipeline that scores and compares, and opens it', async () => {
  const sent = stubApi();
  const dialog = await openAt('/pipelines', /^New pipeline/);
  await userEvent.type(await dialog.findByLabelText('Name'), 'Night scores');
  expect(await dialog.findByRole('radio', { name: 'Score every day' })).toHaveProperty(
    'checked',
    true
  );
  await pick(dialog, 'Compare with (optional)', 'Version 2, production');
  await pick(dialog, 'Runs', 'Some days of the week');
  await userEvent.click(dialog.getByRole('checkbox', { name: 'Friday' }));

  const create = dialog.getByRole('button', { name: 'Create pipeline' });
  await waitFor(() => expect(create.hasAttribute('disabled')).toBe(false));
  await userEvent.click(create);
  await waitFor(() =>
    expect(sent).toEqual([
      {
        path: `/api/projects/${PROJECT}/pipelines`,
        body: {
          name: 'Night scores',
          kind: 'score',
          model: 'card-default',
          version: 3,
          baseline: 2,
          schedule: '0 9 * * 1,2,3,4',
          finish_by: null,
        },
      },
    ])
  );
  await waitFor(() =>
    expect(window.location.pathname).toBe(`/p/${PROJECT}/pipelines/${DAILY.key}`)
  );
});

it('only repeats evaluations where there is no data to score', async () => {
  const sent = stubApi({ choices: { ...CHOICES, can_score: false } });
  const dialog = await openAt('/pipelines', /^New pipeline/);
  const score = await dialog.findByRole('radio', { name: 'Score every day' });
  expect(score.hasAttribute('disabled')).toBe(true);
  expect(
    dialog.getAllByText(
      "There is no connection to the bank's data yet, so only sample projects can score and train."
    )
  ).toHaveLength(2);

  await userEvent.type(dialog.getByLabelText('Name'), 'Again');
  await pick(dialog, 'Runs', 'Only by hand');
  await userEvent.click(dialog.getByRole('button', { name: 'Create pipeline' }));
  await waitFor(() =>
    expect(sent[0]?.body).toEqual({
      name: 'Again',
      kind: 'repeat',
      evaluation: 12,
      schedule: null,
      finish_by: null,
    })
  );
});
