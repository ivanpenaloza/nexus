import { useId } from 'react';
import { useStyletron } from 'baseui';

import { BLOCK_WORDS, Mark, MARKS } from '../marks';
import { INK } from '../parts';
import { minutes, shortDay } from '../time';
import { Cell, CHECK, INPUT, Note, Table } from './ui';

import type { PipelineDetail, RunDetail } from '../types';
import type { Plan } from './changes';

/** What the question is about, and Airflow's own name for the action. */
export function About({
  detail,
  run,
  inAirflow,
}: {
  detail: PipelineDetail;
  run: RunDetail;
  inAirflow: string;
}) {
  return (
    <p style={{ margin: '0 0 12px', fontSize: 14, color: INK.soft }}>
      {detail.name} for {shortDay(run.as_of)}. In Airflow: {inAirflow}.
    </p>
  );
}

export const Points = ({ texts }: { texts: string[] }) => (
  <ul style={{ margin: '12px 0', padding: '0 0 0 18px', fontSize: 14, lineHeight: '21px' }}>
    {texts.map((text) => (
      <li key={text}>{text}</li>
    ))}
  </ul>
);

export function TextInput(props: {
  value: string;
  placeholder: string;
  describedBy?: string;
  onChange: (value: string) => void;
}) {
  const [css] = useStyletron();
  return (
    <input
      type="text"
      maxLength={200}
      value={props.value}
      placeholder={props.placeholder}
      aria-describedby={props.describedBy}
      onChange={(event) => props.onChange(event.target.value)}
      className={css({ ...INPUT, width: '100%' })}
    />
  );
}

const TONES = { kept: 'transparent', changed: '#F1F8F9', bad: '#FDF1F4' };

/** Every block now and afterwards. With `onChoose`, each row can be picked. */
export function PlanTable(props: {
  plan: Plan;
  first: string;
  chosen?: string;
  wholeRun?: string;
  wholeRunNow?: string;
  onChoose?: (block: string | undefined) => void;
}) {
  const { plan, chosen, onChoose } = props;
  const group = useId();
  const isBad = plan.rows.some(({ after }) => after.tone === 'bad');
  const name = (title: string, id: string | undefined) =>
    onChoose ? (
      <label style={{ display: 'flex', gap: 9, cursor: 'pointer' }}>
        <input
          type="radio"
          name={group}
          checked={chosen === id}
          onChange={() => onChoose(id)}
          style={CHECK}
        />
        {title}
      </label>
    ) : (
      title
    );
  return (
    <>
      <Note tone={isBad ? 'warning' : plan.problem ? 'quiet' : 'info'}>
        <strong>{plan.head}</strong> {plan.problem && !isBad ? plan.problem : plan.end}
      </Note>
      <Table
        caption="Now and after"
        head={[{ label: props.first }, { label: 'Now' }, { label: 'After' }]}
        inset="8px"
      >
        {props.wholeRun && (
          <tr style={{ backgroundColor: TONES[plan.run?.tone ?? 'kept'] }}>
            <Cell isHead inset="8px">
              {name(props.wholeRun, undefined)}
            </Cell>
            <Cell>{props.wholeRunNow}</Cell>
            <Cell isLast inset="8px">
              {plan.run && <AfterWord after={plan.run} />}
            </Cell>
          </tr>
        )}
        {plan.rows.map(({ block, after }) => (
          <tr key={block.id} style={{ backgroundColor: TONES[after.tone] }}>
            <Cell isHead inset="8px">
              {name(block.title, block.id)}
            </Cell>
            <Cell>
              <span style={{ whiteSpace: 'nowrap' }}>
                {BLOCK_WORDS[block.state]}
                {block.seconds !== null && `, ${minutes(block.seconds)}`}
              </span>
            </Cell>
            <Cell isLast inset="8px">
              <AfterWord after={after} />
            </Cell>
          </tr>
        ))}
      </Table>
    </>
  );
}

function AfterWord({ after }: { after: Plan['rows'][number]['after'] }) {
  return (
    <span style={{ display: 'flex', gap: 8, color: MARKS[after.mark].ink }}>
      <span style={{ paddingTop: 2 }}>
        <Mark name={after.mark} />
      </span>
      <span>
        <strong style={{ fontWeight: 600 }}>{after.word}</strong>
        {after.why && <span style={{ color: INK.soft }}>. {after.why}</span>}
      </span>
    </span>
  );
}
