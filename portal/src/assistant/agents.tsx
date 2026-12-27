import { useEffect, useId, useState } from 'react';
import { useStyletron } from 'baseui';

import { NexusSymbol } from '../components/nexus-symbol';
import {
  asDone,
  askedOf,
  nowInWords,
  ownWork,
  secondsOf,
  timeInWords,
  workedInWords,
} from './agents-in-words';
import { Icon } from './icons';
import { BEATS, TURNS } from './motion';

import type { ReactNode } from 'react';
import type { AgentStep } from './types';

const COLOR: Record<AgentStep['state'], string> = {
  working: '#0B5CAD',
  done: '#00707F',
  failed: '#B3003F',
};
const GREY = '#4A626B';
const FAILED = 'It could not finish';

/** Who is being asked now, with a line for each agent and what it is doing. */
export function AgentsAtWork(props: { steps: AgentStep[]; isWriting: boolean; since: number }) {
  const { steps, isWriting, since } = props;
  const elapsed = useSecondsSince(since);
  return (
    <Agents
      steps={steps}
      title={nowInWords(steps, isWriting)}
      time={timeInWords(elapsed)}
      elapsed={elapsed}
    />
  );
}

/** One line once the answer is ready. It opens to show every agent that was asked. */
export function AgentsThatWorked(props: { steps: AgentStep[]; isAnswered: boolean }) {
  const { steps, isAnswered } = props;
  return (
    <Agents
      steps={steps}
      title={workedInWords(steps, isAnswered)}
      time={timeInWords(secondsOf(steps))}
    />
  );
}

function Agents(props: {
  steps: AgentStep[];
  title: string;
  time: string;
  /** Seconds since the question. Only while it works. */
  elapsed?: number;
}) {
  const { steps, title, time, elapsed } = props;
  const isLive = elapsed !== undefined;
  const [css, theme] = useStyletron();
  const [isOpen, setIsOpen] = useState(isLive);
  const list = useId();
  const asked = askedOf(steps);
  const doing = steps.find((step) => step.agent === 'orchestrator')?.doing;
  // What it does now is already in the title.
  const own = ownWork(steps).filter((one) => !isLive || one !== doing);
  const line = (
    <>
      <span className={css({ display: 'inline-flex', ...(isLive ? TURNS : {}) })}>
        <NexusSymbol size={18} />
      </span>
      <b className={css({ fontWeight: 600, color: theme.colors.linkText, textAlign: 'left' })}>
        {title}
      </b>
      <Time>{time}</Time>
    </>
  );
  const look = { minHeight: '32px', display: 'inline-flex', alignItems: 'center', gap: '8px' };
  if (!asked.length && !own.length) {
    return <div className={css({ ...look, fontSize: '15px' })}>{line}</div>;
  }
  return (
    <div className={css({ display: 'grid', gap: '4px', fontSize: '15px', lineHeight: 1.45 })}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={list}
        onClick={() => setIsOpen(!isOpen)}
        className={css({ ...PLAIN_BUTTON, ...look, justifySelf: 'start' })}
      >
        {line}
        <Chevron isOpen={isOpen} />
      </button>
      <div id={list} hidden={!isOpen}>
        {asked.length > 0 ? (
          <ul className={css(PLAIN_LIST)}>
            {asked.map((step) => (
              <AgentLine
                key={step.id}
                state={step.state}
                name={step.title}
                verb={step.state === 'working' ? 'Asking' : 'Asked'}
                time={timeInWords(
                  isLive && step.state === 'working'
                    ? Math.max(0, elapsed - Math.floor(step.started))
                    : step.seconds
                )}
                now={step.state === 'working' ? step.doing : step.state === 'failed' ? FAILED : ''}
              >
                <Details step={step} />
              </AgentLine>
            ))}
            {own.length > 0 && (
              <AgentLine state="done" name="Orchestrator">
                <Field name="It did">
                  <Lines did={own} />
                </Field>
              </AgentLine>
            )}
          </ul>
        ) : (
          <div className={css({ paddingLeft: '26px', fontSize: '14px' })}>
            <Lines did={own} />
          </div>
        )}
      </div>
    </div>
  );
}

/** An agent. Pressing it opens what it was asked, what it did and what it answered. */
function AgentLine(props: {
  state: AgentStep['state'];
  name: string;
  verb?: string;
  time?: string;
  /** What it is doing. Once it is open, its details say it. */
  now?: string;
  children: ReactNode;
}) {
  const { state, name, verb, time, now, children } = props;
  const [css] = useStyletron();
  const [isOpen, setIsOpen] = useState(false);
  const details = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={details}
        onClick={() => setIsOpen(!isOpen)}
        className={css({
          ...PLAIN_BUTTON,
          width: '100%',
          minHeight: '44px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          textAlign: 'left',
        })}
      >
        <span
          aria-hidden="true"
          className={css({
            flex: 'none',
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            backgroundColor: COLOR[state],
            ...(state === 'working' ? BEATS : {}),
          })}
        />
        <span className={css({ flex: '1 1 0', minWidth: 0 })}>
          {verb && `${verb} `}
          <b className={css({ fontWeight: 600 })}>{name}</b>
        </span>
        {time && <Time>{time}</Time>}
        <Chevron isOpen={isOpen} />
      </button>
      <div
        id={details}
        hidden={!isOpen}
        className={css({
          margin: '0 0 6px 20px',
          padding: '14px 16px',
          borderRadius: '14px',
          backgroundColor: '#F0F6F8',
          fontSize: '14px',
          overflowWrap: 'anywhere',
        })}
      >
        <dl className={css({ display: 'grid', gap: '8px', margin: 0 })}>{children}</dl>
      </div>
      {now && (!isOpen || state === 'failed') && (
        <div
          className={css({
            padding: '0 0 6px 20px',
            fontSize: '14px',
            color: COLOR[state],
            overflowWrap: 'anywhere',
          })}
        >
          {now}
        </div>
      )}
    </li>
  );
}

function Details({ step }: { step: AgentStep }) {
  const [css] = useStyletron();
  const isWorking = step.state === 'working';
  return (
    <>
      {step.asked && <Field name="Asked">{step.asked}</Field>}
      {(step.did.length > 0 || isWorking) && (
        <Field name="It did">
          <Lines
            did={step.did.filter((one) => !isWorking || one !== step.doing)}
            now={isWorking ? step.doing : ''}
          />
        </Field>
      )}
      {step.answer && (
        <Field name="Answered">
          <b className={css({ fontWeight: 600 })}>{step.answer}</b>
        </Field>
      )}
    </>
  );
}

function Field({ name, children }: { name: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div className={css({ display: 'flex', gap: '12px' })}>
      <dt className={css({ flex: 'none', width: '66px', color: GREY })}>{name}</dt>
      <dd className={css({ flex: '1 1 0', minWidth: 0, margin: 0 })}>{children}</dd>
    </div>
  );
}

/** What an agent did, and in blue what it is doing now. */
function Lines({ did, now }: { did: string[]; now?: string }) {
  const [css] = useStyletron();
  return (
    <ul className={css({ ...PLAIN_LIST, display: 'grid', gap: '3px', overflowWrap: 'anywhere' })}>
      {did.map((one) => (
        <li key={one} className={css({ color: COLOR.done })}>
          {asDone(one)}
        </li>
      ))}
      {now && <li className={css({ color: COLOR.working })}>{now}</li>}
    </ul>
  );
}

function Time({ children }: { children: string }) {
  const [css] = useStyletron();
  return (
    <span
      className={css({
        flex: 'none',
        fontSize: '14px',
        fontVariantNumeric: 'tabular-nums',
        color: GREY,
      })}
    >
      {children}
    </span>
  );
}

function Chevron({ isOpen }: { isOpen: boolean }) {
  const [css] = useStyletron();
  return (
    <span
      className={css({
        flex: 'none',
        display: 'inline-flex',
        color: GREY,
        transform: isOpen ? 'rotate(180deg)' : 'none',
      })}
    >
      <Icon name="open" size={18} />
    </span>
  );
}

/** Whole seconds, counted here so that the time moves between one event and the next. */
function useSecondsSince(since: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor((now - since) / 1000));
}

const PLAIN_LIST = { margin: 0, padding: 0, listStyle: 'none' } as const;
const PLAIN_BUTTON = {
  padding: 0,
  border: 0,
  borderRadius: '8px',
  background: 'transparent',
  color: 'inherit',
  fontFamily: 'inherit',
  fontSize: '15px',
  lineHeight: 1.45,
  cursor: 'pointer',
  ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
} as const;
