import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Modal, ModalBody, ModalButton, ModalFooter, ModalHeader } from 'baseui/modal';

import { Problem } from '../components/layout';
import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { useSetWanted } from './hooks';
import { Mark } from './marks';
import { dayAndClock, withinSentence } from './time';

import type { EngineBrief, Pipeline } from './types';
import type { ReactNode } from 'react';

/** Colours of the pipeline screens that the theme does not have. */
export const INK = { strong: '#0B2A33', soft: '#3D5C65', faint: '#56707A' } as const;
export const LINE = '#DAE9EE';
export const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** A white surface with the corners of the pipeline screens. */
export function Card(props: { children: ReactNode; label?: string }) {
  const [css] = useStyletron();
  return (
    <section
      aria-label={props.label}
      className={css({
        backgroundColor: '#FFFFFF',
        border: `1px solid ${LINE}`,
        borderRadius: '20px',
        overflow: 'hidden',
        isolation: 'isolate', // what is raised inside stays under the dialogs
      })}
    >
      {props.children}
    </section>
  );
}

/** Two or more views of the same thing; one is on. */
export function Segments<T extends string>(props: {
  label: string;
  options: { id: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const [css] = useStyletron();
  return (
    <div
      role="group"
      aria-label={props.label}
      className={css({
        display: 'inline-flex',
        flexWrap: 'wrap',
        padding: '3px',
        borderRadius: '22px',
        backgroundColor: '#EDF2F4',
      })}
    >
      {props.options.map((option) => {
        const isOn = option.id === props.value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={isOn}
            onClick={() => props.onChange(option.id)}
            className={css({
              border: 0,
              minHeight: '36px',
              padding: '0 14px',
              borderRadius: '18px',
              fontFamily: 'inherit',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
              color: isOn ? INK.strong : INK.soft,
              backgroundColor: isOn ? '#FFFFFF' : 'transparent',
              boxShadow: isOn ? '0 1px 4px rgba(0, 55, 70, 0.16)' : 'none',
              ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}` },
            })}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Airflow's own name for something, beside ours. */
export function Code({ children }: { children: ReactNode }) {
  return <code style={{ fontFamily: MONO, fontSize: 13, color: INK.soft }}>{children}</code>;
}

/** A yes-or-no question about an action, with what will happen. */
export function Question(props: {
  title: string;
  confirm: string;
  isSaving: boolean;
  error: unknown;
  canConfirm?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal isOpen onClose={props.onClose} closeable={!props.isSaving} autoFocus>
      <ModalHeader>{props.title}</ModalHeader>
      <ModalBody>
        {props.children}
        {props.error ? <Problem error={props.error} /> : null}
      </ModalBody>
      <ModalFooter>
        <ModalButton kind="tertiary" onClick={props.onClose}>
          Cancel
        </ModalButton>
        <ModalButton
          isLoading={props.isSaving}
          disabled={props.canConfirm === false}
          onClick={props.onConfirm}
        >
          {props.confirm}
        </ModalButton>
      </ModalFooter>
    </Modal>
  );
}

/**
 * Turns a pipeline on or pauses it. While a run is going it first asks whether to wait for its end,
 * as Airflow does. A viewer sees the state and cannot change it.
 */
export function OnSwitch({ pipeline, inline }: { pipeline: Pipeline; inline?: boolean }) {
  const [css] = useStyletron();
  const [isAsking, setIsAsking] = useState(false);
  const set = useSetWanted();
  const of = { project: pipeline.project, pipeline: pipeline.key };
  const isOn = pipeline.wanted === 'on';
  const isPausing = pipeline.wanted === 'pausing';
  const going = pipeline.recent.filter((run) => run.state === 'running' || run.state === 'queued');
  const word = isOn ? 'On' : isPausing ? 'Pausing' : 'Paused';

  if (pipeline.role === 'viewer') {
    return (
      <span className={css({ fontSize: '13px', fontWeight: 600, color: INK.soft })}>{word}</span>
    );
  }

  const handleClick = () => {
    if (!isOn) set.mutate({ ...of, wanted: 'on' });
    else if (going.length) setIsAsking(true);
    else set.mutate({ ...of, wanted: 'paused' });
  };

  return (
    <span
      className={css({
        display: 'inline-flex',
        flexDirection: inline ? 'row' : 'column',
        alignItems: 'center',
        gap: inline ? '8px' : '4px',
        fontSize: '13px',
        lineHeight: '18px',
        fontWeight: 600,
        color: INK.soft,
      })}
    >
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-label={`${pipeline.name}: ${word}`}
        disabled={set.isPending}
        onClick={handleClick}
        className={css({
          position: 'relative',
          width: '42px',
          height: '24px',
          padding: 0,
          border: 0,
          borderRadius: '12px',
          cursor: 'pointer',
          backgroundColor: isOn ? NEXUS_PALETTE.teal600 : isPausing ? '#A87200' : '#6E858D',
          ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '2px' },
        })}
      >
        <span
          className={css({
            position: 'absolute',
            top: '3px',
            left: isOn ? '21px' : '3px',
            width: '18px',
            height: '18px',
            borderRadius: '9px',
            backgroundColor: '#FFFFFF',
            transitionProperty: 'left',
            transitionDuration: '120ms',
          })}
        />
      </button>
      {word}
      {set.error && !isAsking ? (
        <span role="alert" className={css({ color: '#8A0031' })}>
          {set.error.message}
        </span>
      ) : null}
      {isAsking && (
        <PauseQuestion
          run={going[going.length - 1].number}
          name={pipeline.name}
          isSaving={set.isPending}
          error={set.error}
          onClose={() => setIsAsking(false)}
          onChoose={(wanted) =>
            set.mutate({ ...of, wanted }, { onSuccess: () => setIsAsking(false) })
          }
        />
      )}
    </span>
  );
}

function PauseQuestion(props: {
  name: string;
  run: number;
  isSaving: boolean;
  error: unknown;
  onChoose: (wanted: 'pausing' | 'paused') => void;
  onClose: () => void;
}) {
  const [when, setWhen] = useState<'pausing' | 'paused'>('pausing');
  const options = [
    {
      id: 'pausing',
      label: `Pause when run ${props.run} ends`,
      help: 'The run goes on to its end. No new run starts.',
    },
    {
      id: 'paused',
      label: 'Pause now',
      help: 'The block that is running ends. The next ones wait until you turn the pipeline on.',
    },
  ] as const;
  return (
    <Question
      title={`Pause ${props.name}?`}
      confirm="Pause"
      isSaving={props.isSaving}
      error={props.error}
      onConfirm={() => props.onChoose(when)}
      onClose={props.onClose}
    >
      <p style={{ marginTop: 0 }}>Run {props.run} is going.</p>
      {options.map((option) => (
        <label key={option.id} style={{ display: 'flex', gap: 10, padding: '8px 0' }}>
          <input
            type="radio"
            name="pause"
            checked={when === option.id}
            onChange={() => setWhen(option.id)}
          />
          <span>
            <strong>{option.label}</strong>
            <br />
            {option.help}
          </span>
        </label>
      ))}
    </Question>
  );
}

/** Says that Airflow is not answering, and what still works. Nothing when all is well. */
export function EngineNotice({ engine }: { engine: EngineBrief }) {
  const [css] = useStyletron();
  if (engine.state === 'ok') return null;
  return (
    <div
      role="status"
      className={css({
        display: 'flex',
        gap: '10px',
        alignItems: 'flex-start',
        padding: '12px 16px',
        marginBottom: '16px',
        borderRadius: '14px',
        backgroundColor: '#FDF3DC',
        color: '#6B4700',
        fontSize: '15px',
        lineHeight: '22px',
      })}
    >
      <span style={{ paddingTop: 3 }}>
        <Mark name="warning" />
      </span>
      <span>
        {engine.message}
        {engine.since && engine.state !== 'off'
          ? ` Since ${withinSentence(dayAndClock(engine.since))}.`
          : ''}
      </span>
    </div>
  );
}

/** A short confirmation of what was just done. */
export function Done({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const [css] = useStyletron();
  return (
    <div
      role="status"
      className={css({
        position: 'fixed',
        left: '50%',
        bottom: '24px',
        zIndex: 10,
        transform: 'translateX(-50%)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '12px 12px 12px 18px',
        borderRadius: '999px',
        backgroundColor: NEXUS_PALETTE.teal800,
        color: '#FFFFFF',
        fontSize: '15px',
        boxShadow: '0 6px 20px rgba(0, 55, 70, 0.25)',
      })}
    >
      {children}
      <Button
        size="mini"
        kind="tertiary"
        onClick={onClose}
        overrides={{ BaseButton: { style: { color: '#FFFFFF' } } }}
      >
        Close
      </Button>
    </div>
  );
}
