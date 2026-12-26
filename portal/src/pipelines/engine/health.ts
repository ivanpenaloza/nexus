import { clockWithSeconds, dayAndClock, dayOf, lasted } from '../time';
import { ms } from './timeline';

import type { MarkName } from '../marks';
import type { Engine, EnginePart } from '../types';

type Name = EnginePart['name'];

export const PARTS: Record<Name, { title: string; what: string; own: string; without: string }> = {
  scheduler: {
    title: 'Scheduler',
    what: 'Starts every block',
    own: 'Scheduler',
    without: 'No new block starts.',
  },
  reader: {
    title: 'File reader',
    what: 'Dag processor in Airflow',
    own: 'Dag processor',
    without: 'New pipelines and changes to pipelines wait. The others run as always.',
  },
  api: {
    title: 'Airflow API',
    what: 'Takes orders from Nexus',
    own: 'API server',
    without: 'Nexus cannot follow, stop or repeat runs. New orders are saved and sent later.',
  },
  mlflow: {
    title: 'MLflow',
    what: 'Keeps the models',
    own: 'Not a part of Airflow',
    without: 'Training is tried again later. Scoring goes on with the models used before.',
  },
};

/** The scheduler and the reader are only known through the API of Airflow. */
export const isUnknown = (part: EnginePart, engine: Engine) =>
  engine.state === 'down' && part.name !== 'mlflow' && part.state !== 'down';

const filesWithError = (engine: Engine) => engine.pipelines.filter((p) => p.problem).length;
export const filesWords = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

export function stateOf(part: EnginePart, engine: Engine): { mark: MarkName; word: string } {
  if (part.state === 'off') return { mark: 'stopped', word: 'Not installed' };
  if (isUnknown(part, engine)) return { mark: 'waiting', word: 'Not known' };
  const sign = part.name === 'api' || part.name === 'mlflow' ? 'No answer' : 'Stopped';
  if (part.state === 'down') return { mark: 'failed', word: sign };
  const errors = filesWithError(engine);
  if (part.name === 'reader' && errors)
    return {
      mark: 'warning',
      word: `Healthy, ${filesWords(errors)} ${errors === 1 ? 'has' : 'have'} an error`,
    };
  return { mark: 'finished', word: 'Healthy' };
}

export const timeOf = (moment: string, now: string) =>
  dayOf(moment) === dayOf(now) ? clockWithSeconds(moment) : dayAndClock(moment, now);

export function lastSign(part: EnginePart, engine: Engine): string {
  const sign = part.name === 'api' || part.name === 'mlflow' ? 'answer' : 'heartbeat';
  if (part.state === 'off') return '';
  if (!part.last_at) return `No ${sign} yet`;
  const age = `${lasted((ms(engine.now) - ms(part.last_at)) / 1000)} ago`;
  const isFine = part.state === 'ok' && !isUnknown(part, engine);
  return `Last ${sign} ${isFine ? age : `${timeOf(part.last_at, engine.now)}, ${age}`}`;
}

/** What opens under a part. */
export function factsOf(part: EnginePart, engine: Engine): { name: string; value: string }[] {
  const { history } = part;
  const current = history[history.length - 1];
  const stop = history.findIndex((step, i) => step.state === 'down' && i < history.length - 1);
  const facts = [{ name: 'Its name in Airflow', value: PARTS[part.name].own }];
  if (current && !isUnknown(part, engine)) {
    facts.push({
      name: current.state === 'ok' ? 'Healthy since' : 'Stopped since',
      value: timeOf(current.from, engine.now),
    });
  }
  if (stop >= 0) {
    const lastStop = history.map((step) => step.state).lastIndexOf('down', history.length - 2);
    const [from, to] = [history[lastStop].from, history[lastStop + 1].from];
    facts.push({
      name: 'Last stop before',
      value: `${dayAndClock(from, engine.now)}, for ${lasted((ms(to) - ms(from)) / 1000)}`,
    });
  }
  facts.push({ name: 'While it is stopped', value: PARTS[part.name].without });
  return facts;
}

export type Stretch = { state: 'ok' | 'down' | 'unknown'; from: number; to: number };

/** The history as stretches of time until now. */
export function stretchesOf(part: EnginePart, engine: Engine): Stretch[] {
  const now = ms(engine.now);
  const isLost = isUnknown(part, engine);
  const end = isLost ? Math.min(now, ms(part.last_at ?? engine.since ?? engine.now)) : now;
  const stretches: Stretch[] = part.history.map(({ state, from }, i) => {
    const next = part.history[i + 1];
    return { state, from: ms(from), to: next ? ms(next.from) : end };
  });
  if (isLost) stretches.push({ state: 'unknown', from: end, to: now });
  return stretches.filter((stretch) => stretch.to > stretch.from);
}

/** The title of the page and the sentence under it. */
export function summaryOf(engine: Engine, running: string): { title: string; lead: string } {
  const down = (name: Name) => engine.parts.some((p) => p.name === name && p.state === 'down');
  const errors = filesWithError(engine);
  if (engine.state === 'off') return { title: 'There is no Airflow here', lead: engine.message };
  if (engine.state === 'down') {
    if (!engine.since) return { title: 'Connecting to Airflow', lead: engine.message };
    const until = dayAndClock(engine.since, engine.now).replace(/^(T|Y)/, (t) => t.toLowerCase());
    // The loop of Nexus can stop too; then Airflow itself may be well.
    return {
      title: down('api') ? 'Airflow is not answering' : 'No news from Airflow',
      lead: `You see what Nexus knew until ${until}.`,
    };
  }
  if (down('scheduler'))
    return {
      title: 'Airflow starts no new blocks',
      lead: 'Nothing new starts until the scheduler is back.',
    };
  if (down('reader')) return { title: 'Airflow does not see new changes', lead: engine.message };
  if (errors)
    return {
      title: `Airflow is healthy, but cannot read ${filesWords(errors)}`,
      lead: `${errors === 1 ? 'That pipeline' : 'Those pipelines'} cannot start until the file is corrected. The others are not affected.`,
    };
  if (engine.state === 'degraded')
    return { title: 'The engine needs a look', lead: engine.message };
  if (down('mlflow'))
    return {
      title: 'Airflow is healthy, but MLflow is not answering',
      lead: PARTS.mlflow.without,
    };
  const count = engine.pipelines.length;
  const version = engine.version ? `The engine is Airflow ${engine.version}. ` : '';
  const yours = count ? `It runs your ${count === 1 ? 'pipeline' : `${count} pipelines`}. ` : '';
  return { title: 'Airflow is healthy', lead: `${version}${yours}${running}` };
}
