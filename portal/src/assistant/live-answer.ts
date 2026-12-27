import type { AgentStep, AnswerEvent, Card, Chat, Message } from './types';

/** An answer that is being written. */
export type LiveAnswer = {
  /** Undefined until the chat of a first question exists. */
  chat: Chat | undefined;
  /** Undefined until Nexus has kept the question. */
  question: Message | undefined;
  asked: string;
  text: string;
  cards: Card[];
  steps: AgentStep[];
  /** When it was asked, in milliseconds, to count the seconds that it takes. */
  since: number;
};

export function startAnswer(asked: string, chat: Chat | undefined): LiveAnswer {
  return { chat, question: undefined, asked, text: '', cards: [], steps: [], since: Date.now() };
}

/** The answer after one more event. */
export function hear(live: LiveAnswer, event: AnswerEvent): LiveAnswer {
  switch (event.type) {
    case 'asked':
      return { ...live, chat: event.chat, question: event.question };
    case 'said':
      return { ...live, text: live.text + event.text };
    case 'agent': {
      const isNew = live.steps.every((step) => step.id !== event.agent.id);
      return {
        ...live,
        steps: isNew
          ? [...live.steps, event.agent]
          : live.steps.map((step) => (step.id === event.agent.id ? event.agent : step)),
      };
    }
    case 'card':
      return { ...live, cards: [...live.cards, event.card] };
    case 'proposal':
      return {
        ...live,
        cards: [...live.cards, { kind: 'proposal', proposal: event.proposal }],
      };
    case 'go':
    case 'print':
      return {
        ...live,
        cards: [...live.cards, { kind: event.type, to: event.to, title: event.title }],
      };
    default:
      return live;
  }
}

/** What had been said when the person stopped it, until the chat is read again. */
export function asStopped(live: LiveAnswer): Message {
  return {
    id: -1,
    who: 'assistant',
    text: live.text.trim(),
    state: 'stopped',
    cards: live.cards,
    steps: live.steps.map((step) =>
      step.state === 'working' ? { ...step, state: 'done', doing: '' } : step
    ),
    created_at: new Date().toISOString(),
  };
}
