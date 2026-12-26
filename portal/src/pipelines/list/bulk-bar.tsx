import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { useSetWanted } from '../hooks';
import { Question } from '../parts';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { goingRun, idOf } from './words';

import type { Pipeline, Wanted } from '../types';

/** Pauses or turns on all the chosen pipelines. */
export function BulkBar({ chosen, onDone }: { chosen: Pipeline[]; onDone: () => void }) {
  const [css] = useStyletron();
  const [isAsking, setIsAsking] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<unknown>();
  const set = useSetWanted();
  const on = chosen.filter((p) => p.wanted === 'on');
  const notOn = chosen.filter((p) => p.wanted !== 'on');
  const going = on.filter(goingRun);

  const change = async (pipelines: Pipeline[], wantedOf: (pipeline: Pipeline) => Wanted) => {
    setIsSaving(true);
    setError(undefined);
    const results = await Promise.allSettled(
      pipelines.map((p) =>
        set.mutateAsync({ project: p.project, pipeline: p.key, wanted: wantedOf(p) })
      )
    );
    setIsSaving(false);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) return setError(failure.reason);
    setIsAsking(false);
    onDone();
  };

  const handlePause = () => (going.length ? setIsAsking(true) : change(on, () => 'paused'));

  return (
    <div
      role="group"
      aria-label="Chosen pipelines"
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '10px',
        padding: '12px 20px',
        backgroundColor: NEXUS_PALETTE.teal800,
        color: '#FFFFFF',
        fontSize: '15px',
      })}
    >
      <strong role="status" className={css({ marginRight: '10px' })}>
        {chosen.length} chosen
      </strong>
      <Button
        size="compact"
        kind="secondary"
        disabled={!on.length || isSaving}
        onClick={handlePause}
      >
        Pause
      </Button>
      <Button
        size="compact"
        kind="secondary"
        disabled={!notOn.length || isSaving}
        onClick={() => change(notOn, () => 'on')}
      >
        Turn on
      </Button>
      <Button
        size="compact"
        kind="tertiary"
        onClick={onDone}
        overrides={{
          BaseButton: {
            style: { color: '#FFFFFF', ':hover': { backgroundColor: NEXUS_PALETTE.teal700 } },
          },
        }}
      >
        Clear choice
      </Button>
      {error !== undefined && !isAsking && (
        <span role="alert">
          {error instanceof Error ? error.message : 'Some could not be changed. Try again.'}
        </span>
      )}
      {isAsking && (
        <PauseSeveral
          pipelines={on}
          going={going}
          isSaving={isSaving}
          error={error}
          onClose={() => setIsAsking(false)}
          onChoose={(wanted) => change(on, (p) => (going.includes(p) ? wanted : 'paused'))}
        />
      )}
    </div>
  );
}

const WAYS = [
  {
    wanted: 'pausing',
    label: 'Let the runs that are going end first',
    help: 'They go on to their end. No new run starts.',
  },
  {
    wanted: 'paused',
    label: 'Pause now',
    help: 'The blocks that are running end. The next ones wait until you turn the pipeline on.',
  },
] as const;

function PauseSeveral(props: {
  pipelines: Pipeline[];
  going: Pipeline[];
  isSaving: boolean;
  error: unknown;
  onChoose: (wanted: 'pausing' | 'paused') => void;
  onClose: () => void;
}) {
  const [wanted, setWanted] = useState<'pausing' | 'paused'>('pausing');
  const { pipelines, going } = props;
  return (
    <Question
      title={
        pipelines.length === 1
          ? `Pause ${pipelines[0].name}?`
          : `Pause ${pipelines.length} pipelines?`
      }
      confirm="Pause"
      isSaving={props.isSaving}
      error={props.error}
      onConfirm={() => props.onChoose(wanted)}
      onClose={props.onClose}
    >
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        {pipelines.map((p) => (
          <li key={idOf(p)}>
            {p.name}
            {going.includes(p) && `, run ${goingRun(p)?.number} is going`}
          </li>
        ))}
      </ul>
      {WAYS.map((way) => (
        <label key={way.wanted} style={{ display: 'flex', gap: 10, padding: '8px 0' }}>
          <input
            type="radio"
            name="pause-several"
            checked={wanted === way.wanted}
            onChange={() => setWanted(way.wanted)}
          />
          <span>
            <strong>{way.label}</strong>
            <br />
            {way.help}
          </span>
        </label>
      ))}
    </Question>
  );
}
