import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { Mark, markOfRun, MARKS } from '../marks';
import { blockPath, chosenPath } from '../paths';
import { clock, clockWithSeconds, lasted } from '../time';
import { DETAIL, focusRing, LINK, VALUE } from './styles';
import { inSentence } from './words';

import type { Pipeline, RunBrief } from '../types';

/** Up to this many seconds, an expected end is told with its seconds. */
const SHORT = 600;

function title(run: RunBrief, now: string, seenAt: string | null): string {
  const ended = inSentence(run.finished_at ?? run.expected_at, now);
  switch (run.state) {
    case 'running':
      if (seenAt) return `Running ${inSentence(seenAt, now)}`;
      return run.current_block ? `Running, now in ${run.current_block}` : 'Running';
    case 'requested':
      return `Asked for ${ended}`;
    case 'queued':
      return 'Waiting for its turn';
    case 'succeeded':
      return `Finished ${ended}`;
    case 'failed': {
      const when = ended.startsWith('today')
        ? `at ${clock(run.finished_at ?? run.expected_at)}`
        : ended;
      return `Failed ${when}${run.failed_block ? ` in ${run.failed_block.title}` : ''}`;
    }
    case 'stopped':
      return `Stopped ${ended}`;
    case 'missed':
      return `Missed ${ended}`;
  }
}

function detail(run: RunBrief, pipeline: Pipeline, now: string, seenAt: string | null): string {
  const { finish_by, usual_seconds } = pipeline;
  const time = run.seconds === null ? '' : lasted(run.seconds);
  switch (run.state) {
    case 'running': {
      if (seenAt) return 'no news since then';
      if (run.is_late) return finish_by ? `late, its limit was ${finish_by}` : 'late';
      if (!usual_seconds || !run.started_at) return '';
      const end = new Date(run.started_at).getTime() + usual_seconds * 1000;
      if (end <= new Date(now).getTime()) return 'longer than usual';
      return `ends about ${usual_seconds < SHORT ? clockWithSeconds(end) : clock(end)}`;
    }
    case 'succeeded':
      if (run.is_late) return finish_by ? `late, its limit was ${finish_by}` : `late, ${time}`;
      return [finish_by && 'on time', time].filter(Boolean).join(', ');
    case 'requested':
      return 'waits for Airflow';
    case 'stopped':
      return time && `after ${time}`;
    case 'missed':
      return 'it did not start';
    default:
      return '';
  }
}

/** How the last run went or goes. The words open the run; why it failed opens the block. */
export function LastRun(props: { pipeline: Pipeline; now: string; seenAt: string | null }) {
  const [css] = useStyletron();
  const { pipeline, now, seenAt } = props;
  const { project, key, last_run: run } = pipeline;
  if (!run) return <span className={css({ ...VALUE, fontWeight: 500 })}>No runs yet</span>;
  const mark = markOfRun(run);
  const isFailed = run.state === 'failed';
  return (
    <>
      <span className={css({ ...VALUE, color: MARKS[mark].ink })}>
        <span className={css({ paddingTop: '4px' })}>
          <Mark name={mark} />
        </span>
        <Link
          to={chosenPath(project, key, run.number)}
          className={css({
            color: 'inherit',
            textDecoration: 'none',
            borderRadius: '4px',
            ':hover': { textDecoration: 'underline' },
            ':focus-visible': focusRing,
          })}
        >
          {title(run, now, seenAt)}
        </Link>
      </span>
      {isFailed ? (
        <Link
          to={
            run.failed_block
              ? blockPath(project, key, run.number, run.failed_block.id)
              : chosenPath(project, key, run.number)
          }
          className={css({ ...LINK, fontSize: '13px', lineHeight: '19px' })}
        >
          {run.problem ?? 'See why'}
        </Link>
      ) : (
        <span className={css(DETAIL)}>
          {run.state === 'running' && !seenAt && (
            <Progress done={run.blocks_done} total={run.blocks_total} />
          )}
          {detail(run, pipeline, now, seenAt)}
        </span>
      )}
    </>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  const [css] = useStyletron();
  const color = (i: number) => (i < done ? '#00707F' : i === done ? '#0B5CAD' : '#D3E2E7');
  return (
    <span
      role="img"
      aria-label={`${done} of ${total} blocks done`}
      className={css({
        display: 'inline-flex',
        gap: '2px',
        marginRight: '8px',
        verticalAlign: '1px',
      })}
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={css({
            width: `${Math.min(11, Math.floor(76 / total))}px`,
            height: '5px',
            borderRadius: '3px',
            backgroundColor: color(i),
          })}
        />
      ))}
    </span>
  );
}
