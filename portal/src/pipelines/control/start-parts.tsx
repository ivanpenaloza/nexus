import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link } from 'react-router-dom';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Code, INK } from '../parts';
import { longDay } from '../time';
import { CHECK, FieldError, INPUT, Labelled, NARROW, PlainButton } from './ui';

import type { ReactNode } from 'react';

export type Mode = 'one' | 'past';

export function Title({ children, about }: { children: ReactNode; about?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 12px' }}>
      <h2 style={{ margin: 0, fontSize: 20, lineHeight: '26px', color: INK.strong }}>{children}</h2>
      {about}
    </div>
  );
}

export const Trigger = ({ airflowId }: { airflowId: string }) => (
  <span style={{ fontSize: 14, color: INK.soft }}>
    Trigger in Airflow <Code>{airflowId}</Code>
  </span>
);

/** One run, or one for each of many days. */
export function ModeChoice({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const [css] = useStyletron();
  const options = [
    { id: 'one', label: 'One run', help: 'For one day, as soon as it can start' },
    { id: 'past', label: 'Past days', help: 'One new run for each day, a backfill in Airflow' },
  ] as const;
  return (
    <div
      role="radiogroup"
      aria-label="How many runs"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '12px',
        [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)' },
      })}
    >
      {options.map(({ id, label, help }) => (
        <label
          key={id}
          className={css({
            display: 'flex',
            gap: '12px',
            padding: '11px 14px',
            borderRadius: '14px',
            cursor: 'pointer',
            fontSize: '14px',
            lineHeight: '20px',
            color: INK.soft,
            backgroundColor: mode === id ? '#F1F8F9' : '#FFFFFF',
            boxShadow:
              mode === id ? `inset 0 0 0 2px ${NEXUS_PALETTE.teal600}` : 'inset 0 0 0 1px #A9C6CE',
          })}
        >
          <input
            type="radio"
            name="mode"
            checked={mode === id}
            onChange={() => onChange(id)}
            style={CHECK}
          />
          <span>
            <strong className={css({ display: 'block', fontSize: '15px', color: INK.strong })}>
              {label}
            </strong>
            {help}
          </span>
        </label>
      ))}
    </div>
  );
}

export function DayField(props: {
  day: string;
  today: string;
  problem: string | undefined;
  onChange: (day: string) => void;
}) {
  const [css] = useStyletron();
  return (
    <div className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: '8px 16px' })}>
      <Labelled label="The day the run is about">
        <input
          type="date"
          max={props.today}
          value={props.day}
          aria-invalid={Boolean(props.problem)}
          onChange={(event) => props.onChange(event.target.value)}
          className={css({ ...INPUT, width: '172px' })}
        />
      </Labelled>
      {props.problem ? (
        <FieldError>{props.problem}</FieldError>
      ) : (
        <strong className={css({ fontSize: '15px', lineHeight: '44px', fontWeight: 600 })}>
          {longDay(props.day)}
        </strong>
      )}
    </div>
  );
}

/** What was asked for, in place of the form's own button. */
export function Started(props: {
  title: string;
  text: string;
  link: { to: string; label: string };
  onAnother: () => void;
}) {
  return (
    <div role="status">
      <Title>{props.title}</Title>
      <p style={{ margin: '4px 0 16px', fontSize: 15, lineHeight: '22px', color: INK.soft }}>
        {props.text}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Button size="compact" $as={Link} to={props.link.to}>
          {props.link.label}
        </Button>
        <PlainButton onClick={props.onAnother}>Start another</PlainButton>
      </div>
    </div>
  );
}
