import { MarkedWord, markOfBlock, BLOCK_WORDS } from '../marks';
import { blockPath } from '../paths';
import { clockWithSeconds, minutes, secondsOf } from '../time';
import { TextLink } from '../../components/text-link';
import { INK } from '../parts';
import { Cell, Table, TextButton } from './ui';
import { momentOf, valueText } from './words';

import type { PipelineDetail, RunBlock, RunDetail } from '../types';

const INSET = '24px';

/** The blocks of a run, with what can be done from each. */
export function RunBlocks(props: {
  detail: PipelineDetail;
  run: RunDetail;
  now: number;
  onAgain?: (block: string) => void;
  onMark?: (block: string) => void;
}) {
  const { detail, run, now, onAgain, onMark } = props;
  return (
    <Table
      caption={`Blocks of run ${run.number}`}
      inset={INSET}
      head={[
        {
          label: (
            <>
              Block<span style={{ fontWeight: 400 }}>, a task in Airflow</span>
            </>
          ),
        },
        { label: 'Status' },
        { label: 'Started', isExtra: true },
        { label: 'Lasted', isExtra: true },
        { label: 'Try', isExtra: true },
        { label: 'Result', isExtra: true },
        { label: <span style={{ position: 'absolute', left: -10000 }}>Actions</span> },
      ]}
    >
      {run.blocks.map((block) => {
        const seconds = block.seconds ?? secondsOf(block, now);
        return (
          <tr key={block.id}>
            <Cell isHead inset={INSET}>
              <TextLink to={blockPath(detail.project, detail.key, run.number, block.id)}>
                {block.title}
              </TextLink>
            </Cell>
            <Cell>
              <MarkedWord
                name={markOfBlock({ state: block.state, attempts: block.attempts.length })}
                word={BLOCK_WORDS[block.state]}
              />
            </Cell>
            <Cell isExtra>
              {block.started_at && momentOf(block.started_at, run.as_of, detail.timezone)}
            </Cell>
            <Cell isExtra>{seconds !== null && minutes(seconds)}</Cell>
            <Cell isExtra>{tryOf(block, detail.tries)}</Cell>
            <Cell isExtra>
              <span style={{ color: block.message ? INK.strong : INK.soft }}>
                {resultOf(block, detail.timezone)}
              </span>
            </Cell>
            <Cell isLast inset={INSET} align="right">
              <span style={{ display: 'inline-flex', flexWrap: 'wrap', margin: '-6px -8px' }}>
                {onAgain && (
                  <TextButton
                    label={`Run again from ${block.title}`}
                    onClick={() => onAgain(block.id)}
                  >
                    Run again from here
                  </TextButton>
                )}
                {onMark && (
                  <TextButton label={`Mark ${block.title} as`} onClick={() => onMark(block.id)}>
                    Mark as
                  </TextButton>
                )}
              </span>
            </Cell>
          </tr>
        );
      })}
    </Table>
  );
}

/** "2 of 3"; after a person ran it again there can be more tries than usual. */
export function tryOf(block: RunBlock, tries: number): string {
  const count = block.attempts.length;
  if (!count) return '';
  return count > tries ? String(count) : `${count} of ${tries}`;
}

function resultOf(block: RunBlock, zone: string): string {
  if (block.state === 'retrying' && block.retry_at)
    return `Tries again at ${clockWithSeconds(block.retry_at, zone)}`;
  if (block.message) return block.message;
  if (block.metrics.length) {
    return block.metrics
      .slice(0, 3)
      .map((metric) => `${metric.label} ${valueText(metric.value, metric.unit)}`)
      .join(', ');
  }
  if (['running', 'queued', 'waiting'].includes(block.state) && block.usual_seconds !== null)
    return `Usually takes ${minutes(block.usual_seconds)}`;
  return '';
}
