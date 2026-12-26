import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useApi } from '../api/api-context';
import { ApiError } from '../api/client';
import { countQuestion, keepChat, keepMessages, refreshChat } from './hooks';
import { asStopped, hear, startAnswer } from './live-answer';

import type { LiveAnswer } from './live-answer';
import type { AnswerEvent, Chat } from './types';

const CUT = 'The answer was cut. Ask again.';
const STILL_ANSWERING = { tries: 6, everyMs: 500 };

/** What Nexus could not do, and the question it was about, so nobody writes it twice. */
export type Unanswered = { question: string; error: unknown };

/**
 * The open chat and the answer that is being written. It lives outside the window, so an
 * answer goes on while the window is closed or another screen opens.
 */
export function useConversation(does: {
  where: () => { path: string; search: string };
  onGo: (to: string) => void;
  onPrint: (to: string) => void;
}) {
  const { api } = useApi();
  const client = useQueryClient();
  const [chatId, setChatId] = useState<number>();
  const [live, setLive] = useState<LiveAnswer>();
  const [problem, setProblem] = useState<Unanswered>();
  const latest = useRef(does);
  const stopping = useRef<AbortController>();
  useEffect(() => {
    latest.current = does;
  });
  useEffect(() => () => stopping.current?.abort(), []);

  const ask = useCallback(
    async (question: string, chat: Chat | undefined) => {
      if (stopping.current) return;
      const control = new AbortController();
      stopping.current = control;
      let answer = startAnswer(question, chat);
      let isEnded = false;
      setLive(answer);
      setProblem(undefined);

      const onEvent = (event: AnswerEvent) => {
        answer = hear(answer, event);
        setLive(answer);
        if (event.type === 'asked') {
          keepChat(client, event.chat);
          countQuestion(client);
        }
        if (event.type === 'go') latest.current.onGo(event.to);
        if (event.type === 'print') latest.current.onPrint(event.to);
        if (event.type === 'done' || event.type === 'problem') {
          isEnded = true;
          const { chat: into, question: asked } = answer;
          if (into && asked) keepMessages(client, into, event.kept ? [asked, event.kept] : [asked]);
          if (event.type === 'problem') {
            setProblem({ question: '', error: new ApiError(0, 'problem', event.message) });
          }
          control.abort(); // nothing comes after it, so the line is not kept open
        }
      };

      try {
        const into = chat ?? (await api.send<Chat>('POST', '/assistant/chats'));
        if (!chat) {
          answer = { ...answer, chat: into };
          setLive(answer);
          setChatId(into.id);
          keepChat(client, into);
          keepMessages(client, into, []);
        }
        const { path, search } = latest.current.where();
        await patiently(control.signal, () =>
          api.stream<AnswerEvent>(
            `/assistant/chats/${into.id}/questions`,
            { text: question, path, search },
            { signal: control.signal, onEvent }
          )
        );
        if (!isEnded && answer.chat && answer.question) {
          keepMessages(client, answer.chat, [answer.question, asStopped(answer)]);
          if (!control.signal.aborted) {
            setProblem({ question: '', error: new ApiError(0, 'cut', CUT) });
          }
          const { id } = answer.chat;
          setTimeout(() => refreshChat(client, id), 1500); // Nexus is still keeping it
        } else if (!isEnded) {
          setProblem({ question, error: undefined }); // it was stopped before Nexus had it
        }
      } catch (error) {
        setProblem({ question, error });
      } finally {
        stopping.current = undefined;
        setLive(undefined);
      }
    },
    [api, client]
  );

  return {
    chatId,
    live,
    problem,
    ask,
    stop: useCallback(() => stopping.current?.abort(), []),
    /** Opens a chat, or an empty one without `id`. */
    open: useCallback((id: number | undefined) => {
      setChatId(id);
      setProblem(undefined);
    }, []),
    forget: useCallback(() => setProblem(undefined), []),
  };
}

export type Conversation = ReturnType<typeof useConversation>;

/** After Stop, Nexus needs a moment to end the answer before it takes a new question. */
async function patiently(signal: AbortSignal, send: () => Promise<void>) {
  for (let tries = 1; ; tries += 1) {
    try {
      return await send();
    } catch (error) {
      const isEnding = error instanceof ApiError && error.code === 'still-answering';
      if (!isEnding || tries === STILL_ANSWERING.tries || signal.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, STILL_ANSWERING.everyMs));
    }
  }
}
