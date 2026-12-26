import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { HeadingMedium } from 'baseui/typography';
import { Link } from 'react-router-dom';

import { OUTLINED } from '../control/ui';
import { momentOf } from '../control/words';
import { BLOCK_WORDS, markOfBlock, StatePill } from '../marks';
import { INK } from '../parts';
import { blockPath, chosenPath, controlPath } from '../paths';
import { longDay } from '../time';

import type { ReactNode } from 'react';
import type { BlockDetail, PipelineDetail, RunDetail } from '../types';

type Props = { detail: PipelineDetail; run: RunDetail | undefined; data: BlockDetail };

/** The name and state of the block, when it ran, and what can be done from here. */
export function BlockTitle(props: Props) {
  const [css] = useStyletron();
  const { data } = props;
  const { block } = data;
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: '14px 24px',
        marginBottom: '18px',
      })}
    >
      <div>
        <HeadingMedium
          as="h1"
          margin={0}
          overrides={{
            Block: {
              style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px' },
            },
          }}
        >
          {block.title}
          <StatePill
            name={markOfBlock({ state: block.state, attempts: block.attempts.length })}
            word={BLOCK_WORDS[block.state]}
          />
        </HeadingMedium>
        <p
          className={css({
            margin: '6px 0 0',
            fontSize: '15px',
            lineHeight: '22px',
            color: INK.soft,
          })}
        >
          {leadOf(props)}
        </p>
      </div>
      <Actions {...props} />
    </div>
  );
}

function leadOf({ detail, data }: Props): string {
  const { block, run, attempt } = data;
  const tried = block.attempts.find((one) => one.attempt === attempt);
  const moment = (at: string) => momentOf(at, run.as_of, detail.timezone);
  const day = `For ${longDay(run.as_of)}`;
  if (!tried?.started_at) return `${day}. Not started. A block is a task in Airflow.`;
  const end = tried.finished_at
    ? ` to ${moment(tried.finished_at)}`
    : block.state === 'running'
      ? ', still running'
      : '';
  const most = Math.max(detail.tries, block.attempts.length);
  return `${day}. ${moment(tried.started_at)}${end}. Try ${attempt} of ${most}. A block is a task in Airflow.`;
}

/** What can be done is done in the other screen, which first says what will happen. */
function Actions({ detail, run, data }: Props) {
  const { project, key, role, engine } = detail;
  const { number } = data.run;
  const { id, state } = { id: data.info.id, state: data.block.state };
  const cause = data.run.failed_block;
  const isAway = engine.state === 'down' || engine.state === 'off';
  const canChange = role !== 'viewer' && run !== undefined && !isAway;
  const canAgain = canChange && (run.can.again || run.can.again_as_new);
  const didNotRun = state === 'not_run' && cause !== null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      <Go to={chosenPath(project, key, number, id)}>Open in the graph</Go>
      {canChange && run.can.mark && (
        <Go to={controlPath(project, key, { run: number, block: id, do: 'mark' })}>Mark as</Go>
      )}
      {didNotRun ? (
        <Go to={blockPath(project, key, number, cause.id)} isMain>
          Go to {cause.title}
        </Go>
      ) : (
        canAgain && (
          <Go
            to={controlPath(project, key, { run: number, block: id, do: 'again' })}
            isMain={state === 'failed' || state === 'stopped'}
          >
            {run.can.again ? 'Run again from here' : 'Run again'}
          </Go>
        )
      )}
    </div>
  );
}

const Go = (props: { to: string; isMain?: boolean; children: ReactNode }) => (
  <Button
    $as={Link}
    to={props.to}
    size="compact"
    kind={props.isMain ? 'primary' : 'secondary'}
    overrides={props.isMain ? undefined : OUTLINED}
  >
    {props.children}
  </Button>
);
