import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import { dataWords } from '../about-data';
import { open, setUpStory } from '../control/__tests__/open';
import { startedBy as startedInSentence } from '../control/words';
import { limitOf } from '../one/scale';
import { startedBy } from '../one/words';
import { INFO, PROJECT, RUNS } from './samples';

import type { BlockDetail, BlockInfo, Field, PipelineDetail } from '../types';

setUpStory();

const DAILY = 'card-default-daily';
const setting = (name: string, label: string, value: unknown): Field => ({
  ...{ name, label, value, help: '', unit: '', per_run: false },
  ...{ kind: 'data' as const, options: [], min: null, max: null },
});
const TABLES = [
  { table: 'bureau', columns: ['score'], within: 45 },
  { table: 'movements', columns: [], within: null },
];
const block = (name: string, fields: Field[]): BlockInfo => ({
  ...INFO[0],
  stage: 'data',
  block: name,
  fields,
});
const JOIN = block('data.join@1', [
  setting('tables', 'Tables to add', TABLES),
  setting('versions', 'Versions to read', {}),
]);

/** The sample pipeline, as if its only block were about data. */
const openWith = (address: string, only: BlockInfo) =>
  open(`${DAILY}${address}`, (path, _, usual) =>
    path.endsWith(`/pipelines/${DAILY}`)
      ? { ...(usual as PipelineDetail), blocks: [only], connections: [] }
      : undefined
  );

it('writes lists and groups of values as people read them', () => {
  expect(dataWords(TABLES)).toBe('bureau (score), at most 45 days old; movements');
  expect(dataWords({ 'card-accounts': 3, bureau: 2 })).toBe('card-accounts 3, bureau 2');
  expect(dataWords(['a', 'b'])).toBe('a, b');
  expect(dataWords([]) + dataWords({})).toBe('');
});

it('says that new data started a run, which has no time limit', () => {
  const run = { ...RUNS[29], trigger: 'data' as const, requested_by: 'lucia@nexus.example' };
  expect(startedBy(run)).toBe('New data');
  expect(startedInSentence(run)).toBe('Started by new data');
  const versions = [{ number: run.version, schedule: '0 9 * * *', finish_by: '09:30' }];
  expect(limitOf(run, versions as PipelineDetail['versions'])).toBeNull();
});

it('leads to Data instead of starting the pipeline that cleans files', async () => {
  openWith('', block('data.clean@1', []));
  const link = await screen.findByRole('link', { name: 'Open Data' });
  expect(link.getAttribute('href')).toBe(`/p/${PROJECT}?tab=data`);
  expect(screen.queryByRole('link', { name: 'Start a run' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Change time' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Past days' })).toBeNull();
});

it('explains it also in the screen to start a run', async () => {
  openWith('/control', block('data.clean@1', []));
  expect(await screen.findByText(/starts by itself when a file is uploaded/)).toBeDefined();
  expect(screen.queryByRole('region', { name: 'Start a run' })).toBeNull();
});

it('starts one that joins tables, but never for past days', async () => {
  openWith('/control?do=past', JOIN);
  expect(await screen.findByRole('region', { name: 'Start a run' })).toBeDefined();
  expect(screen.getByLabelText('The day the run is about')).toBeDefined();
  expect(screen.queryByRole('radio', { name: /Past days/ })).toBeNull();
});

it('shows the settings of a block that joins tables in words', async () => {
  open(`${DAILY}/runs/29/evaluate`, (path, _, usual) =>
    path.includes('/runs/29/blocks/evaluate') && !path.includes('/log')
      ? {
          ...(usual as BlockDetail),
          info: JOIN,
          settings: [
            { ...JOIN.fields[0], changed: false },
            { ...JOIN.fields[1], value: { bureau: 2 }, changed: true },
          ],
        }
      : undefined
  );
  await userEvent.click(await screen.findByRole('tab', { name: /^Settings/ }));
  const table = within(await screen.findByRole('table', { name: 'Settings used' }));
  expect(table.getByText('bureau (score), at most 45 days old; movements')).toBeDefined();
  expect(table.getByText('bureau 2')).toBeDefined();
  expect(table.getByText('Nexus says it in each run')).toBeDefined();
});
