import { Cell, Table, TextButton } from '../control/ui';
import { momentOf } from '../control/words';
import { BLOCK_WORDS, markOfBlock, MarkedWord } from '../marks';
import { minutes, secondsOf } from '../time';
import { Pad } from './pad';

import type { BlockDetail, PipelineDetail } from '../types';

/** Every try of the block in this run. */
export function TriesTab(props: {
  detail: PipelineDetail;
  data: BlockDetail;
  now: number;
  onOpenLog: (attempt: number) => void;
}) {
  const { detail, data, now } = props;
  const { attempts } = data.block;
  const moment = (at: string | null) => (at ? momentOf(at, data.run.as_of, detail.timezone) : '');
  return (
    <Pad
      note={`A block gets up to ${detail.tries === 1 ? '1 try' : `${detail.tries} tries`}, ${detail.retry_minutes} minutes apart. Wrong data and too little memory are not tried again. Run again gives the block its tries again.`}
    >
      {attempts.length === 0 ? (
        <p style={{ margin: 0 }}>This block has no tries yet.</p>
      ) : (
        <Table
          caption="Tries"
          minWidth="680px"
          head={[
            { label: 'Try' },
            { label: 'Status' },
            { label: 'Started' },
            { label: 'Ended' },
            { label: 'Lasted' },
            { label: 'Why it ended' },
            { label: 'Log' },
          ]}
        >
          {attempts.map((one) => {
            const seconds = one.seconds ?? secondsOf(one, now);
            return (
              <tr key={one.attempt}>
                <Cell isHead>{one.attempt}</Cell>
                <Cell>
                  <MarkedWord
                    name={markOfBlock({ state: one.state, attempts: 1 })}
                    word={BLOCK_WORDS[one.state]}
                  />
                </Cell>
                <Cell>{moment(one.started_at)}</Cell>
                <Cell>{moment(one.finished_at)}</Cell>
                <Cell>{seconds !== null && minutes(seconds)}</Cell>
                <Cell>{one.message}</Cell>
                <Cell isLast>
                  <span style={{ display: 'block', margin: '-6px -8px' }}>
                    <TextButton
                      label={`Open the log of try ${one.attempt}`}
                      onClick={() => props.onOpenLog(one.attempt)}
                    >
                      Open log
                    </TextButton>
                  </span>
                </Cell>
              </tr>
            );
          })}
        </Table>
      )}
    </Pad>
  );
}
