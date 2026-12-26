import { INK } from '../parts';
import { clock, clockWithSeconds, lasted } from '../time';
import { endOf, lanesOf } from './plan';
import { TimeLine } from './time-line';
import { listed, plural, settingText } from './words';

import type { PastJob, PastPreview, PipelineDetail, RunBrief } from '../types';
import type { Lane } from './plan';
import type { Change } from './settings';

/** What somebody is about to ask for. */
export type Wish = {
  detail: PipelineDetail;
  /** The newest runs, to know which days already have one. */
  runs: RunBrief[];
  now: number;
} & (
  | {
      kind: 'one';
      name: string;
      day: string;
      changes: Change[];
      /** The pipeline is turned on first. */
      turnsOn: boolean;
    }
  | { kind: 'past'; preview: PastPreview; jobs: PastJob[] }
);

/** The time line and plain sentences about it. */
export function WillHappen({ wish }: { wish: Wish }) {
  const { detail, now } = wish;
  const lanes = lanesOf(detail.recent, detail.usual_seconds, now, isHeld(wish));
  const mine = wish.kind === 'one' ? oneLane(wish, lanes) : pastLanes(wish);
  const all = [...lanes, ...mine];
  const own = mine[mine.length - 1];
  const facts = wish.kind === 'one' ? oneFacts(wish, own, lanes) : pastFacts(wish, own, mine);
  return (
    <>
      {detail.usual_seconds !== null && (
        <TimeLine lanes={all} now={now} zone={detail.timezone} heldWhy={heldWhy(detail)} />
      )}
      <dl
        style={{
          display: 'grid',
          gridTemplateColumns: '76px minmax(0, 1fr)',
          gap: '9px 14px',
          margin: 0,
          fontSize: 15,
          lineHeight: '22px',
        }}
      >
        {facts.map(([name, text]) => (
          <div key={name} style={{ display: 'contents' }}>
            <dt style={{ color: INK.soft }}>{name}</dt>
            <dd style={{ margin: 0 }}>{text}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const cannotSend = ({ engine, ready }: PipelineDetail) =>
  engine.state === 'down' || ready !== 'ready';

const isHeld = (wish: Wish) =>
  cannotSend(wish.detail) ||
  (wish.detail.wanted !== 'on' && !(wish.kind === 'one' && wish.turnsOn));

function heldWhy(detail: PipelineDetail): string {
  if (detail.engine.state === 'down') return 'starts when Airflow answers';
  if (detail.ready !== 'ready') return 'starts when Airflow has read the pipeline';
  return 'waits until the pipeline is on';
}

type OneWish = Extract<Wish, { kind: 'one' }>;
type PastWish = Extract<Wish, { kind: 'past' }>;

function oneLane(wish: OneWish, before: Lane[]): Lane[] {
  const start = endOf(before, wish.now);
  const usual = (wish.detail.usual_seconds ?? 0) * 1000;
  return [
    { name: wish.name, kind: isHeld(wish) ? 'held' : 'mine', start, end: start + usual, parts: 1 },
  ];
}

function pastLanes({ detail, preview, jobs, now }: PastWish): Lane[] {
  const usual = (detail.usual_seconds ?? 0) * 1000;
  const lanes: Lane[] = [];
  let free = now;
  for (const job of jobs) {
    const left = Math.max(1, job.total - job.done);
    lanes.push({
      name: 'Other past days',
      kind: 'next',
      start: free,
      end: free + left * usual,
      parts: left,
    });
    free += left * usual;
  }
  if (!preview.count) return lanes;
  const length = preview.seconds === null ? preview.count * usual : preview.seconds * 1000;
  const name = plural(preview.count, 'past day');
  const kind = cannotSend(detail) ? 'held' : 'mine';
  return [...lanes, { name, kind, start: free, end: free + length, parts: preview.count }];
}

type Fact = [name: string, text: string];

const aboutClock = (moment: number, detail: PipelineDetail) =>
  `About ${((detail.usual_seconds ?? 0) < 300 ? clockWithSeconds : clock)(moment, detail.timezone)}`;

function startOfHeld(detail: PipelineDetail): string {
  if (detail.engine.state === 'down')
    return 'When Airflow answers again. Until then it is saved in Nexus.';
  if (detail.ready !== 'ready') return 'When Airflow has read the pipeline.';
  return 'When someone turns the pipeline on.';
}

function oneFacts(wish: OneWish, own: Lane, before: Lane[]): Fact[] {
  const { detail, changes, day, runs } = wish;
  const usual = detail.usual_seconds;
  const last = before[before.length - 1];
  const facts: Fact[] = [];
  if (own.kind === 'held') facts.push(['Starts', startOfHeld(detail)]);
  else if (!last) facts.push(['Starts', 'At once.']);
  else {
    const when = usual === null ? 'When' : `${aboutClock(own.start, detail)}, when`;
    facts.push(['Starts', `${when} ${last.name.replace('Run', 'run')} ends. One run at a time.`]);
  }
  if (usual === null) facts.push(['Takes', 'Not known yet, because no run has finished.']);
  else if (own.kind === 'held') facts.push(['Takes', `About ${lasted(usual)}.`]);
  else {
    facts.push(['Ends', `${aboutClock(own.end, detail)}. It usually takes ${lasted(usual)}.`]);
  }
  facts.push(...commonFacts(detail, 1));
  facts.push([
    'Settings',
    changes.length
      ? changes
          .map(({ field, value }) => {
            const [next, old] = [settingText(value, field), settingText(field.value, field)];
            return `${field.label}: ${next}, not ${old}.`;
          })
          .join(' ')
      : `As in pipeline version ${detail.version}.`,
  ]);
  const same = runs.filter((run) => run.as_of === day && run.state !== 'missed');
  if (same.length) {
    const names = listed(same.map((run) => String(run.number)));
    const [noun, verb] = same.length > 1 ? ['Runs', 'stay as they are'] : ['Run', 'stays as it is'];
    facts.push(['Kept', `${noun} ${names}, for the same day, ${verb}.`]);
  }
  return facts;
}

function pastFacts(wish: PastWish, own: Lane | undefined, lanes: Lane[]): Fact[] {
  const { detail, preview, jobs } = wish;
  if (!own || !preview.count) return [];
  const facts: Fact[] = [];
  if (own.kind === 'held') facts.push(['Starts', startOfHeld(detail)]);
  else if (lanes.length > 1)
    facts.push([
      'Starts',
      `When the past days asked for by ${jobs[jobs.length - 1].created_by} end.`,
    ]);
  else facts.push(['Starts', 'At once.']);
  if (preview.seconds !== null) {
    const each = preview.count > 1 ? `${preview.count} runs, one after the other. ` : '';
    facts.push(['Takes', `${each}About ${lasted(preview.seconds)} in all.`]);
  }
  facts.push(['Where', 'On a separate copy of the pipeline, so its own runs are never delayed.']);
  facts.push(...commonFacts(detail, preview.count));
  facts.push(['Settings', `As in pipeline version ${detail.version}.`]);
  if (preview.days.some((day) => day.will_run && day.has)) {
    facts.push(['Kept', 'The runs these days already have. Each new run stands beside them.']);
  }
  if (detail.wanted !== 'on') facts.push(['After', 'The pipeline stays paused.']);
  return facts;
}

function commonFacts(detail: PipelineDetail, runs: number): Fact[] {
  const blocks = detail.blocks.length;
  const facts: Fact[] = [];
  if (blocks) facts.push(['Blocks', `All ${blocks} run${runs > 1 ? ', for each day' : ''}.`]);
  if (detail.mode === 'trial')
    facts.push(['Trial', 'Does not count. Only scheduled runs count for a trial.']);
  if (detail.blocks.some((block) => block.stage === 'train'))
    facts.push(['Makes', 'A new version of the model. Nobody uses it until an owner decides.']);
  return facts;
}
