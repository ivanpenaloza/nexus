import { chosenPath } from '../paths';
import { clockWithSeconds, dayAndClock, dayOf, longDay } from '../time';
import { filesWords } from './health';

import type { Engine, Pipeline } from '../types';

/** Something that is wrong, what it means and how to put it right. */
export type Fault = {
  id: string;
  title: string;
  text: string;
  works: string[];
  stops: string[];
  /** For the person who runs the server. */
  repair: string;
  /** The service of docker-compose.yml to start again. */
  service?: string;
  errors?: { name: string; text: string; link: string }[];
};

const HISTORY = 'History, models, evaluations and maps';
const CATCH_UP =
  'When it is back, Airflow starts the latest missed run of each pipeline. Older ones stay missed until you run them.';

/** The next planned run, as "Card default daily, tomorrow at 09:00". */
function nextRun(pipelines: Pipeline[], now: string): string | null {
  const [next] = pipelines
    .filter((p) => p.next_runs.length)
    .sort((a, b) => a.next_runs[0].localeCompare(b.next_runs[0]));
  if (!next) return null;
  const when = dayAndClock(next.next_runs[0], now).replace(', ', ' at ');
  return `${next.name}, ${when.replace(/^T/, 't')}`;
}

export function faultsOf(engine: Engine, pipelines: Pipeline[]): Fault[] {
  const isDown = (name: string) => engine.parts.some((p) => p.name === name && p.state === 'down');
  const next = nextRun(pipelines, engine.now);
  const planned = `Runs on a schedule.${next ? ` The next one is ${next}.` : ''}`;
  const faults: Fault[] = [];

  if (engine.state === 'down' && engine.since) {
    const isAirflow = isDown('api');
    faults.push({
      id: 'api',
      title: 'Tell the person who runs the server now',
      text: `${
        isAirflow
          ? 'Airflow does not answer Nexus.'
          : 'The part of Nexus that talks with Airflow has stopped. Airflow itself may be well.'
      } When the two are in touch again, Nexus sends what waits and brings back what happened. This screen looks again every 2 seconds.`,
      works: ['Start a run, pause or turn on: saved, and sent later', HISTORY],
      stops: ['Stop a run or run it again', 'New lines in the logs', 'Live progress'],
      repair: isAirflow
        ? 'Start the API of Airflow again on the server. This does not touch the blocks that are running.'
        : 'Start the API of Nexus again on the server. This does not touch the blocks that are running.',
      service: isAirflow ? 'airflow-api' : 'api',
    });
  }
  if (engine.state !== 'down' && isDown('scheduler')) {
    faults.push({
      id: 'scheduler',
      title: 'Tell the person who runs the server now',
      text: `The scheduler, the part of Airflow that starts every block, has stopped. ${CATCH_UP}`,
      works: ['Pause or turn on a pipeline', HISTORY],
      stops: ['New blocks', 'Start a run or run it again: both wait', planned],
      repair:
        'Start the scheduler again on the server. Blocks that are running stop with it, and Airflow tries them again.',
      service: 'airflow-scheduler',
    });
  }
  if (engine.state !== 'down' && isDown('reader')) {
    faults.push({
      id: 'reader',
      title: 'Tell the person who runs the server',
      text: 'The file reader, the part of Airflow that reads the pipelines, has stopped.',
      works: ['The pipelines that Airflow already knows', HISTORY],
      stops: ['New pipelines', 'Changes to the time or the blocks of a pipeline'],
      repair:
        'Start the file reader again on the server. This does not touch the blocks that are running.',
      service: 'airflow-reader',
    });
  }
  if (isDown('mlflow')) {
    faults.push({
      id: 'mlflow',
      title: 'MLflow is not answering',
      text: 'MLflow keeps the models and the numbers of each training. Tell the person who runs the server.',
      works: ['Scoring with models that were used before', 'Runs, evaluations and maps'],
      stops: [
        'Training: it is tried again some minutes later',
        'Scoring with a model for the first time',
      ],
      repair: 'Start MLflow again on the server. Models and numbers are kept.',
      service: 'mlflow',
    });
  }
  const broken = engine.pipelines.filter((p) => p.problem);
  if (broken.length) {
    const others = engine.pipelines.length - broken.length;
    const names = broken.map((p) => p.name).join(', ');
    faults.push({
      id: 'files',
      title: `Airflow cannot read ${filesWords(broken.length)}`,
      text: `Airflow reads each pipeline from a file. The file of ${names} has an error, so it cannot start. Tell the person who runs the server, or change the pipeline.`,
      works: [
        ...(others
          ? [`The other ${others === 1 ? 'pipeline' : `${others} pipelines`}, as always`]
          : []),
        `The history of ${names}`,
      ],
      stops: [`New runs of ${names}, on a schedule or by hand`],
      repair: 'Correct what the error says. Airflow then reads the file again by itself.',
      errors: broken.map((p) => ({
        name: `${p.name}, ${p.engine_id}`,
        text: p.problem ?? '',
        link: chosenPath(p.project, p.key),
      })),
    });
  }
  return faults;
}

/** A message for the person who runs the server. `command` only fits this kind of server. */
export const messageOf = (fault: Fault, engine: Engine, command: string | null): string =>
  [
    `Nexus, ${longDay(dayOf(engine.now))}, ${clockWithSeconds(engine.now)}.`,
    fault.text,
    fault.repair,
    ...(fault.errors ?? []).map((error) => `${error.name}: ${error.text}`),
    command,
  ]
    .filter(Boolean)
    .join('\n');
