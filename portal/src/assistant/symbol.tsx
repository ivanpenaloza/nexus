import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import { NexusSymbol } from '../components/nexus-symbol';
import { TURNS } from './motion';
import { cornerOf, placeOf, SYMBOL } from './place';

import type { KeyboardEvent, PointerEvent, RefObject } from 'react';
import type { Place } from './types';
import type { Size } from './place';

const FAR = 5; // pixels: less than this is a click, not a move
const STEP = 0.04; // of the window, for each press of an arrow key
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
};

/** The Nexus symbol that opens the assistant. People leave it wherever they want. */
export function AssistantSymbol(props: {
  buttonRef: RefObject<HTMLButtonElement>;
  place: Place | null;
  size: Size;
  isOpen: boolean;
  isWorking: boolean;
  onPress: () => void;
  /** While it moves. */
  onMove: (place: Place) => void;
  /** Where it was left. */
  onLeave: (place: Place) => void;
}) {
  const [css] = useStyletron();
  const { place, size, isOpen, isWorking, onPress, onMove, onLeave } = props;
  const corner = cornerOf(place, size);
  const drag = useRef<{ x: number; y: number; left: number; top: number; isFar: boolean }>();
  const moved = useRef<Place>();
  const wasDragged = useRef(false);
  const [isDragging, setIsDragging] = useState(false);

  // Signing out or leaving the page with a key still down also keeps the last place.
  const leave = useRef(onLeave);
  useEffect(() => {
    leave.current = onLeave;
  });
  useEffect(() => () => void (moved.current && leave.current(moved.current)), []);

  const move = (next: Place) => {
    moved.current = next;
    onMove(next);
  };
  const settle = () => {
    if (moved.current) onLeave(moved.current);
    moved.current = undefined;
  };

  const start = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    wasDragged.current = false;
    drag.current = { x: event.clientX, y: event.clientY, ...corner, isFar: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const follow = (event: PointerEvent<HTMLButtonElement>) => {
    const from = drag.current;
    if (!from) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (!from.isFar && Math.hypot(dx, dy) <= FAR) return;
    from.isFar = true;
    setIsDragging(true);
    move(placeOf({ left: from.left + dx, top: from.top + dy }, size));
  };
  const end = () => {
    wasDragged.current = drag.current?.isFar ?? false;
    drag.current = undefined;
    setIsDragging(false);
    settle();
  };
  const press = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault(); // the page stays where it is
    const now = placeOf(corner, size);
    const next = { x: now.x + arrow[0], y: now.y + arrow[1] };
    move(placeOf(cornerOf(next, size), size));
  };

  return (
    <button
      data-no-print
      ref={props.buttonRef}
      type="button"
      aria-label={
        isWorking ? 'Nexus assistant, working' : `${isOpen ? 'Close' : 'Open'} the Nexus assistant`
      }
      aria-expanded={isOpen}
      aria-describedby="assistant-symbol-help"
      title="Drag it to where you want it"
      onPointerDown={start}
      onPointerMove={follow}
      onPointerUp={end}
      onPointerCancel={end}
      onClick={() => {
        if (!wasDragged.current) onPress();
        wasDragged.current = false;
      }}
      onKeyDown={press}
      onKeyUp={(event) => event.key in ARROWS && settle()}
      onBlur={settle}
      style={{ left: `${corner.left}px`, top: `${corner.top}px` }}
      className={css({
        position: 'fixed',
        zIndex: 20,
        width: `${SYMBOL}px`,
        height: `${SYMBOL}px`,
        padding: 0,
        border: 0,
        borderRadius: '50%',
        backgroundColor: 'transparent',
        cursor: isDragging ? 'grabbing' : 'grab',
        touchAction: 'none',
        userSelect: 'none',
        filter: 'drop-shadow(0 3px 6px rgba(0, 30, 34, .28))',
        ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
      })}
    >
      <span
        className={css({
          display: 'block',
          height: `${SYMBOL}px`,
          ...(isWorking ? TURNS : { ':hover': TURNS }),
        })}
      >
        <NexusSymbol size={SYMBOL} />
      </span>
      <span id="assistant-symbol-help" hidden>
        The arrow keys move it.
      </span>
    </button>
  );
}
