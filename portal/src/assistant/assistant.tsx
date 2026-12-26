import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { printPage } from '../print/print-page';
import { ChatWindow } from './chat-window';
import { useAssistantState, useSavePlace } from './hooks';
import { besideSymbol, cornerOf } from './place';
import { AssistantSymbol } from './symbol';
import { useConversation } from './use-conversation';
import { useScreenSize } from './use-screen-size';

import type { AssistantState, Place } from './types';

/**
 * The Nexus assistant: its symbol on top of every screen, and its chat beside it. It is outside
 * the routes, so the chat stays open while it opens other screens.
 */
export function Assistant() {
  const state = useAssistantState();
  // Until Nexus says where the symbol was left, it is not drawn: it never jumps.
  return state.data ? <Ready state={state.data} /> : null;
}

function Ready({ state }: { state: AssistantState }) {
  const size = useScreenSize();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const here = pathname + search;
  const now = useRef({ pathname, search });
  now.current = { pathname, search };

  const [isOpen, setIsOpen] = useState(false);
  const [moving, setMoving] = useState<Place>();
  const [way, setWay] = useState<{ from: string; to: string }>();
  const hasGone = useRef(false);
  const symbol = useRef<HTMLButtonElement>(null);
  const save = useSavePlace();
  const place = moving ?? state.place;
  const corner = cornerOf(place, size);
  const at = besideSymbol(corner, size);

  const go = useCallback(
    (to: string) => {
      const from = now.current.pathname + now.current.search;
      if (from === to) return;
      const isOnTheWay = hasGone.current; // one answer can pass through several screens
      setWay((way) => ({ from: isOnTheWay && way?.to === from ? way.from : from, to }));
      hasGone.current = true;
      navigate(to);
    },
    [navigate]
  );
  const print = useCallback(
    (to: string) => {
      go(to);
      void printPage(to.split('?')[0]);
    },
    [go]
  );
  const conversation = useConversation({
    where: () => ({ path: now.current.pathname, search: now.current.search }),
    onGo: go,
    onPrint: print,
  });

  const isAnswering = conversation.live !== undefined;
  useEffect(() => {
    hasGone.current = false;
  }, [isAnswering]);

  const close = () => {
    setIsOpen(false);
    symbol.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <AssistantSymbol
        buttonRef={symbol}
        place={place}
        size={size}
        isOpen={isOpen}
        isWorking={isAnswering}
        onPress={() => setIsOpen(!isOpen)}
        onMove={setMoving}
        onLeave={(left) => save.mutate(left, { onSettled: () => setMoving(undefined) })}
      />
      {isOpen && (
        <ChatWindow
          state={state}
          conversation={conversation}
          where={{ path: pathname, search }}
          at={at}
          onBack={way?.to === here ? () => navigate(way.from) : undefined}
          onPrint={print}
          onClose={close}
        />
      )}
    </>
  );
}
