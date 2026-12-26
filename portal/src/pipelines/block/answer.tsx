import { formatCount } from '../../components/format';
import { listed, lowerFirst, plural } from '../control/words';
import { BLOCK_WORDS } from '../marks';
import { clockWithSeconds, lasted, secondsOf } from '../time';
import {
  isMeasured,
  LimitDrawing,
  percent,
  TimeDrawing,
  timedTries,
  TriesDrawing,
} from './drawings';

import type { ReactNode } from 'react';
import type { Attempt, BlockDetail, BlockProblem, PipelineDetail, RunDetail } from '../types';

export type About = {
  detail: PipelineDetail;
  run: RunDetail | undefined;
  data: BlockDetail;
  now: number;
};
type Answer = { head: string; more: string; drawing?: ReactNode };

/** Chooses what to say about a block from its state, its tries and its problem. */
export function answerOf(props: About): Answer {
  const { data } = props;
  const { block, attempt } = data;
  const tried = block.attempts.find((one) => one.attempt === attempt);
  const isOlder = tried !== undefined && attempt < block.attempts.length;
  if (isOlder) return olderTry(props, tried);
  switch (block.state) {
    case 'failed':
    case 'retrying':
      return failed(props, tried);
    case 'running':
      return running(props, tried);
    case 'succeeded':
      return finished(props, tried);
    case 'stopped':
      return {
        head: 'Stopped before it finished.',
        more: block.message ?? 'Someone stopped the run. The blocks that finished before are kept.',
        drawing: tried && timeOf(props, tried, 'Time before it stopped'),
      };
    case 'skipped':
      return {
        head: 'Skipped. Someone marked it, so it did not run.',
        more: block.message ?? 'It has no tries, no log and no files.',
      };
    case 'not_run':
      return didNotRun(props);
    case 'queued':
      return {
        head: 'Waiting for a free place.',
        more: `It needs ${plural(data.info.places, 'place')}. It starts when Airflow has them free.`,
      };
    case 'waiting':
      return waiting(props);
  }
}

function timeOf({ data, now }: About, tried: Attempt, title: string): ReactNode {
  const seconds = tried.seconds ?? secondsOf(tried, now);
  if (seconds === null) return undefined;
  const { usual_seconds: usual } = data.block;
  return <TimeDrawing title={title} seconds={seconds} usual={usual} state={tried.state} />;
}

/** All the tries in time, or only the time of this one when there is just one. */
function triesOrTime(props: About, tried: Attempt | undefined, title: string): ReactNode {
  const { data, detail, now } = props;
  const tries = timedTries(data.block.attempts);
  if (tries.length > 1) {
    const name = `Tries of ${data.info.title}`;
    return <TriesDrawing title={name} tries={tries} now={now} zone={detail.timezone} />;
  }
  return tried && timeOf(props, tried, title);
}

const KIND_HEADS: Record<BlockProblem['kind'], string> = {
  wrong: 'The data or a setting is wrong.',
  outside: 'Another system did not answer.',
  memory: 'It needed more memory than it may use.',
  bug: 'An error in its code stopped it.',
};

function failed(props: About, tried: Attempt | undefined): Answer {
  const { data, detail } = props;
  const { block, problem, attempt } = data;
  const next =
    block.state === 'retrying'
      ? `Try ${attempt + 1} starts${block.retry_at ? ` at ${clockWithSeconds(block.retry_at, detail.timezone)}` : ' soon'}.`
      : '';
  if (!problem) {
    return {
      head: block.state === 'retrying' ? `Try ${attempt} failed.` : 'It failed.',
      more: [tried?.message ?? block.message ?? 'The log says more.', next].join(' ').trim(),
      drawing: triesOrTime(props, tried, 'Time of this try'),
    };
  }
  const answer = problemAnswer(props, problem, tried);
  return next ? { ...answer, more: `${problem.message} ${next}` } : answer;
}

function problemAnswer(props: About, problem: BlockProblem, tried: Attempt | undefined): Answer {
  const { attempts } = props.data.block;
  if (isMeasured(problem)) {
    const measure = lowerFirst(problem.measure ?? 'share of rows');
    const [most, ...rest] = problem.parts;
    const sum = problem.parts.reduce((all, part) => all + part.rows, 0);
    const of = problem.rows === null ? '' : ` of ${formatCount(problem.rows)}`;
    const parts = most
      ? `That is ${formatCount(sum)}${of} rows${rest.length ? `, ${formatCount(most.rows)} of them from: ${most.label}` : ''}.`
      : problem.message;
    return {
      head: `The data check stopped it: ${measure} are ${percent(problem.share)}, and the limit is ${percent(problem.limit)}.`,
      more: `${parts} The same data would fail again, so there was no other try.`,
      drawing: <LimitDrawing problem={problem} />,
    };
  }
  const why = {
    wrong: 'The same data would fail again, so there was no other try.',
    memory: 'It would need as much again, so there was no other try.',
    outside: attempts.length > 1 ? `It was tried ${attempts.length} times.` : '',
    bug: attempts.length > 1 ? `It was tried ${attempts.length} times.` : '',
  }[problem.kind];
  const isMessageHead = problem.kind === 'wrong';
  return {
    head: isMessageHead ? problem.message : KIND_HEADS[problem.kind],
    more: `${isMessageHead ? '' : problem.message} ${why}`.trim(),
    drawing: triesOrTime(props, tried, 'Time of this try'),
  };
}

function olderTry(props: About, tried: Attempt): Answer {
  const { data } = props;
  const later = `Try ${data.attempt + 1} came after it.`;
  const { problem } = data;
  return {
    head: `Try ${tried.attempt} ${tried.state === 'failed' ? 'failed' : `was ${lowerFirst(BLOCK_WORDS[tried.state])}`}${problem ? `: ${lowerFirst(KIND_HEADS[problem.kind])}` : '.'}`,
    more: `${problem?.message ?? tried.message ?? ''} ${later}`.trim(),
    drawing: triesOrTime(props, tried, 'Time of this try'),
  };
}

function running(props: About, tried: Attempt | undefined): Answer {
  const { data, detail, now } = props;
  const { usual_seconds: usual } = data.block;
  const seconds = tried ? secondsOf(tried, now) : null;
  const drawing = tried && triesOrTime(props, tried, 'Time so far');
  if (seconds === null || !tried?.started_at) return { head: 'Running.', more: data.info.about };
  const so = `${lasted(seconds)} so far.`;
  if (usual === null) return { head: `Running: ${so}`, more: data.info.about, drawing };
  const isLong = seconds > Math.max(usual * 1.5, usual + 10);
  const end = new Date(tried.started_at).getTime() + usual * 1000;
  const ends = isLong ? '' : `It should end at about ${clockWithSeconds(end, detail.timezone)}.`;
  const after = nextBlocks(detail, data.info.id);
  const then = after.length
    ? `${listed(after)} ${after.length > 1 ? 'start' : 'starts'} after it.`
    : 'It is the last block.';
  return {
    head: `${isLong ? 'Taking longer than usual' : 'Running normally'}: ${so} It usually takes ${lasted(usual)}.`,
    more: `${ends} ${then}`.trim(),
    drawing,
  };
}

function finished(props: About, tried: Attempt | undefined): Answer {
  const { data } = props;
  const { usual_seconds: usual, attempts } = data.block;
  if (!tried || tried.state !== 'succeeded') {
    return {
      head: 'Someone marked it as finished.',
      more: data.block.message ?? 'Its work was not done, so it left no file.',
      drawing: tried && timeOf(props, tried, 'Time of the last try'),
    };
  }
  const drawing = triesOrTime(props, tried, 'Time of this try');
  const seconds = tried.seconds ?? secondsOf(tried);
  const time = seconds === null ? '' : ` in ${lasted(seconds)}`;
  if (attempts.length > 1) {
    const before = attempts[attempts.length - 2];
    const why = before.message ? `Try ${before.attempt}: ${before.message}` : '';
    return {
      head: `Finished at try ${tried.attempt},${time}.`,
      more: `${why} ${data.info.about}`.trim(),
      drawing,
    };
  }
  const isUsual = usual !== null && seconds !== null && Math.abs(seconds - usual) < 3;
  const beside =
    usual === null ? '.' : isUsual ? ', its usual time.' : `. It usually takes ${lasted(usual)}.`;
  return { head: `Finished${time}${beside}`, more: data.info.about, drawing };
}

/** The titles of the blocks right after one, or right before it. */
const nextBlocks = (detail: PipelineDetail, id: string) =>
  titlesOf(
    detail,
    detail.connections.filter((one) => one.from === id).map((one) => one.to)
  );
const blocksBefore = (detail: PipelineDetail, id: string) => [
  ...new Set(detail.connections.filter((one) => one.to === id).map((one) => one.from)),
];
const titlesOf = (detail: PipelineDetail, ids: string[]) =>
  detail.blocks.filter((block) => ids.includes(block.id)).map((block) => block.title);

function waiting({ data, detail, run }: About): Answer {
  if (data.run.state === 'missed') {
    return {
      head: 'Did not run, because the run was missed.',
      more: 'It never started, so it has no tries, no log and no files.',
    };
  }
  const { usual_seconds: usual } = data.block;
  const before = blocksBefore(detail, data.info.id).filter(
    (id) => run?.blocks.find((block) => block.id === id)?.state !== 'succeeded'
  );
  const names = titlesOf(detail, before);
  const time = usual === null ? '' : ` It usually takes ${lasted(usual)}.`;
  return {
    head: names.length ? `Waiting for ${listed(names)}.` : 'Waiting for its turn.',
    more: names.length
      ? `It starts when ${names.length > 1 ? 'they finish' : 'that block finishes'}.${time}`
      : `It starts when the run starts.${time}`,
  };
}

function didNotRun({ data }: About): Answer {
  const { failed_block: cause } = data.run;
  const why = cause ? `because ${cause.title} failed` : 'because the run ended before it';
  return {
    head: `Did not run, ${why}.`,
    more: 'It never started, so it has no tries, no log and no files.',
  };
}
