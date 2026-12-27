import { useStyletron } from 'baseui';

import { AgentsAtWork, AgentsThatWorked } from './agents';
import { AnswerCard } from './cards';
import { SaidText } from './said-text';

import type { ReactNode } from 'react';
import type { LiveAnswer } from './live-answer';
import type { Message } from './types';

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
      {message.steps.length > 0 && (
        <AgentsThatWorked steps={message.steps} isAnswered={message.state === 'done'} />
      )}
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
      <AgentsAtWork steps={live.steps} isWriting={live.text !== ''} since={live.since} />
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
