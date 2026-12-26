import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import { ApiError } from '../api/client';
import { Loading, Problem } from '../components/layout';
import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { ChatList, ChooseChat, nameOf } from './chat-list';
import { useChat, useChats, useIdeas } from './hooks';
import { Idea } from './idea';
import { IconButton } from './icon-button';
import { Icon } from './icons';
import { Answered, Answering, Asked } from './messages';
import { RISES } from './motion';
import { QuestionBox } from './question-box';

import type { AssistantState, Chat } from './types';
import type { besideSymbol } from './place';
import type { Conversation } from './use-conversation';

const FEW_QUESTIONS = 10;
const NEAR_THE_END = 80; // pixels: someone reading further up is not moved

/** The chat, beside the symbol. */
export function ChatWindow(props: {
  state: AssistantState;
  conversation: Conversation;
  /** The screen the person has open. */
  where: { path: string; search: string };
  at: ReturnType<typeof besideSymbol>;
  /** After the assistant opened a screen: takes the person to the one before. */
  onBack: (() => void) | undefined;
  onPrint: (to: string) => void;
  onClose: () => void;
}) {
  const [css, theme] = useStyletron();
  const { state, conversation, at, onPrint, onClose } = props;
  const { chatId, live, problem, ask, open } = conversation;
  const [draft, setDraft] = useState('');
  const [layer, setLayer] = useState<'chats' | 'choose'>();
  const chats = useChats(true);
  const chat = useChat(chatId);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const isHere = live !== undefined && live.chat?.id === chatId;
  const messages = chat.data?.messages.filter((one) => !isHere || one.id !== live.question?.id);
  const isEmpty = !isHere && (chatId === undefined || messages?.length === 0);
  const chatOf = (id: number | undefined) => chats.data?.find((one) => one.id === id);
  const openChat: Chat | undefined = chat.data ?? chatOf(chatId);
  const ideas = useIdeas(props.where, isEmpty && state.connected);
  const isFull = problem?.error instanceof ApiError && problem.error.code === 'too-many-chats';

  useEffect(() => box.current?.focus({ preventScroll: true }), [chatId]);

  // A question that Nexus could not take goes back to the box, so nobody writes it twice.
  useEffect(() => {
    if (problem?.question) setDraft((now) => now || problem.question);
  }, [problem]);

  const isNearTheEnd = useRef(true);
  useLayoutEffect(() => {
    isNearTheEnd.current = true;
  }, [chatId, live?.asked]);
  useLayoutEffect(() => {
    const element = list.current;
    if (element && isNearTheEnd.current) element.scrollTop = element.scrollHeight;
  }, [live, chat.data, chatId, props.onBack]);

  const send = (question: string) => {
    if (live || !question.trim()) return;
    setDraft('');
    setLayer(undefined);
    void ask(question.trim(), openChat);
  };
  const startNew = () => {
    if ((chats.data?.length ?? 0) >= state.most_chats) return setLayer('choose');
    setLayer(undefined);
    open(undefined);
    box.current?.focus();
  };
  const last = messages?.at(-1);

  return (
    <section
      data-no-print
      role="dialog"
      aria-label="Nexus assistant"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (layer) setLayer(undefined);
        else onClose();
      }}
      style={{
        left: `${at.left}px`,
        top: `${at.top}px`,
        width: `${at.width}px`,
        height: `${at.height}px`,
        transformOrigin: at.origin,
      }}
      className={css({
        position: 'fixed',
        zIndex: 21,
        display: 'flex',
        flexDirection: 'column',
        borderRadius: '24px',
        backgroundColor: theme.colors.backgroundPrimary,
        boxShadow: '0 18px 50px rgba(0, 30, 34, .3), 0 0 0 1px #C4D9DF',
        fontSize: '15px',
        lineHeight: 1.45,
        ...RISES,
      })}
    >
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '8px 8px 8px 12px',
          borderBottom: '1px solid #DAE9EE',
        })}
      >
        <button
          type="button"
          aria-expanded={layer === 'chats'}
          onClick={() => setLayer(layer === 'chats' ? undefined : 'chats')}
          className={css({
            flex: '1 1 0',
            minWidth: 0,
            minHeight: '44px',
            padding: '0 8px',
            border: 0,
            background: 'transparent',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontFamily: 'inherit',
            fontSize: '16px',
            fontWeight: 600,
            textAlign: 'left',
            color: 'inherit',
            cursor: 'pointer',
            borderRadius: '10px',
            ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '-2px' },
          })}
        >
          <span
            className={css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}
          >
            {nameOf(openChat)}
          </span>
          <Icon name="open" size={18} />
        </button>
        <IconButton icon="add" name="New chat" onPress={startNew} />
        <IconButton icon="close" name="Close" onPress={onClose} />
      </div>

      {layer === 'chats' && (
        <ChatList
          chats={chats.data}
          error={chats.error}
          most={state.most_chats}
          openId={chatId}
          onOpen={(id) => {
            open(id);
            setLayer(undefined);
          }}
          onDeleted={(id) => id === chatId && open(undefined)}
        />
      )}

      <div
        ref={list}
        onScroll={({ currentTarget: at }) => {
          isNearTheEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < NEAR_THE_END;
        }}
        className={css({
          flex: '1 1 0',
          minHeight: 0,
          overflowY: 'auto',
          padding: '20px',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          alignContent: isEmpty ? 'center' : 'start',
          gap: '16px',
        })}
      >
        {isEmpty && !ideas.isLoading && (
          <>
            <h2
              className={css({
                margin: 0,
                fontSize: '26px',
                lineHeight: 1.15,
                fontWeight: 600,
                color: NEXUS_PALETTE.teal800,
              })}
            >
              {ideas.data?.title ?? 'What do you need from Nexus?'}
            </h2>
            {ideas.data && (
              <div className={css({ display: 'grid', gap: '8px' })}>
                {ideas.data.ideas.map((idea) => (
                  <Idea key={idea} text={idea} onPress={() => send(idea)} />
                ))}
              </div>
            )}
          </>
        )}
        {chatId !== undefined && !messages && !isHere ? (
          chat.error ? (
            <Problem error={chat.error} />
          ) : (
            <Loading />
          )
        ) : null}
        {messages?.map((message, i) => (
          <Fragment key={message.id}>
            {i > 0 && i === messages.length - state.remembered_messages && <Forgotten />}
            {message.who === 'person' ? (
              <Asked text={message.text} />
            ) : (
              <Answered
                message={message}
                chatId={chatId}
                onPrint={onPrint}
                // Only the question that waits for an answer has its buttons.
                onChoose={message === last && !live ? send : undefined}
              />
            )}
          </Fragment>
        ))}
        {isHere && (
          <>
            <Asked text={live.asked} />
            <Answering live={live} chatId={chatId} onPrint={onPrint} />
          </>
        )}
        {props.onBack && !live && (
          <button
            type="button"
            onClick={props.onBack}
            className={css({
              justifySelf: 'start',
              minHeight: '44px',
              padding: '0 18px',
              border: 0,
              borderRadius: '999px',
              backgroundColor: theme.colors.backgroundPrimary,
              boxShadow: 'inset 0 0 0 1px #A9C6CE',
              fontFamily: 'inherit',
              fontSize: '15px',
              fontWeight: 600,
              color: NEXUS_PALETTE.teal800,
              cursor: 'pointer',
              ':hover': { backgroundColor: theme.colors.backgroundSecondary },
              ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
            })}
          >
            Back to the screen before
          </button>
        )}
        {problem?.error && !isFull ? <Problem error={problem.error} /> : null}
        {!state.connected && (
          <Note>
            The assistant is not connected in this installation. Whoever looks after Nexus can
            connect it. Everything else works.
          </Note>
        )}
        {state.connected && state.questions_left <= FEW_QUESTIONS && (
          <Note>
            {state.questions_left === 1
              ? '1 question left today.'
              : `${state.questions_left} questions left today.`}
          </Note>
        )}
      </div>
      {/* Read aloud once, when it ends, and not at every new word. */}
      <div role="status" className={css(HIDDEN)}>
        {live
          ? 'Working on the answer'
          : last?.who === 'assistant'
            ? last.text.replaceAll('**', '')
            : ''}
      </div>

      {(layer === 'choose' || isFull) && chats.data && (
        <ChooseChat
          chats={chats.data}
          most={state.most_chats}
          onKeep={() => {
            setLayer(undefined);
            conversation.forget();
          }}
          onDeleted={() => {
            setLayer(undefined);
            open(undefined);
            // The question that did not fit is asked now.
            if (isFull && problem.question) {
              setDraft('');
              void ask(problem.question, undefined);
            }
          }}
        />
      )}
      <QuestionBox
        boxRef={box}
        draft={draft}
        onDraft={setDraft}
        onSend={() => send(draft)}
        onStop={conversation.stop}
        isAnswering={live !== undefined}
        isConnected={state.connected}
        canSpeak={state.speech}
      />
    </section>
  );
}

const HIDDEN = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

/** Above this line the assistant does not remember the chat. */
function Forgotten() {
  const [css, theme] = useStyletron();
  return (
    <p
      className={css({
        margin: 0,
        paddingTop: '12px',
        borderTop: '1px solid #C4D9DF',
        fontSize: '14px',
        color: theme.colors.contentSecondary,
      })}
    >
      Nexus remembers this chat from here on.
    </p>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <p className={css({ margin: 0, fontSize: '14px', color: theme.colors.contentSecondary })}>
      {children}
    </p>
  );
}
