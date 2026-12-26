import { useState } from 'react';
import { useStyletron } from 'baseui';

import { NexusSymbol } from '../components/nexus-symbol';
import { AgentsGraph, agentsInWords, AgentsList } from './agents-graph';
import { AnswerCard } from './cards';
import { Icon } from './icons';
import { SaidText } from './said-text';

import type { ReactNode } from 'react';
import type { LiveAnswer } from './live-answer';
import type { AgentStep, Message } from './types';

export function Asked({ text }: { text: string }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        justifySelf: 'end',
        maxWidth: '86%',
        padding: '11px 16px',
        borderRadius: '18px 18px 4px 18px',
        backgroundColor: '#003746',
        color: '#fff',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
      })}
    >
      {text}
    </div>
  );
}

type Actions = {
  chatId: number | undefined;
  onPrint: (to: string) => void;
  /** Answers what the assistant asked. Without it, that question is over. */
  onChoose?: (answer: string) => void;
};

/** An answer that has ended. Its agents are one line that can be opened again. */
export function Answered({ message, ...actions }: { message: Message } & Actions) {
  const [css, theme] = useStyletron();
  return (
    <Answer>
      {message.steps.length > 0 && <Worked steps={message.steps} />}
      {message.text && <SaidText text={message.text} />}
      {message.cards.map((card, i) => (
        <AnswerCard key={i} card={card} isLive={false} {...actions} />
      ))}
      {message.state !== 'done' && (
        <div className={css({ fontSize: '14px', color: theme.colors.contentSecondary })}>
          {message.state === 'stopped'
            ? 'You stopped this answer.'
            : 'This answer was not finished.'}
        </div>
      )}
    </Answer>
  );
}

/** The answer that is being written, with its agents at work. */
export function Answering({ live, ...actions }: { live: LiveAnswer } & Actions) {
  return (
    <Answer>
      <AgentsAtWork steps={live.steps} answer={live.text ? 'working' : 'waiting'} isOver={false} />
      {live.text && <SaidText text={live.text} />}
      {live.cards.map((card, i) => (
        <AnswerCard key={i} card={card} isLive {...actions} />
      ))}
    </Answer>
  );
}

function Answer({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div className={css({ display: 'grid', gap: '14px', gridTemplateColumns: 'minmax(0, 1fr)' })}>
      {children}
    </div>
  );
}

function AgentsAtWork(props: {
  steps: AgentStep[];
  answer: 'waiting' | 'working' | 'done' | 'failed';
  isOver: boolean;
}) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'grid',
        gap: '14px',
        padding: '14px 12px',
        border: '1px solid #DAE9EE',
        borderRadius: '14px',
        backgroundColor: '#F6FAFB',
      })}
    >
      <AgentsGraph steps={props.steps} answer={props.answer} />
      <AgentsList steps={props.steps} isOver={props.isOver} />
    </div>
  );
}

function Worked({ steps }: { steps: AgentStep[] }) {
  const [css, theme] = useStyletron();
  const [isOpen, setIsOpen] = useState(false);
  const isFailed = steps.some((step) => step.agent === 'orchestrator' && step.state === 'failed');
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className={css({
          justifySelf: 'start',
          minHeight: '32px',
          padding: 0,
          border: 0,
          background: 'transparent',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          fontFamily: 'inherit',
          fontSize: '14px',
          fontWeight: 600,
          color: theme.colors.linkText,
          cursor: 'pointer',
          ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
        })}
      >
        <NexusSymbol size={18} />
        {agentsInWords(steps)}
        <span
          className={css({ display: 'inline-flex', transform: isOpen ? 'rotate(180deg)' : 'none' })}
        >
          <Icon name="open" size={16} />
        </span>
      </button>
      {isOpen && <AgentsAtWork steps={steps} answer={isFailed ? 'failed' : 'done'} isOver />}
    </>
  );
}
