import { useEffect } from 'react';

import type { RefObject } from 'react';

const TAB_MS = 300;
/** From the last key to a press of the mouse a person needs longer than this. */
const HAND_MS = 400;

const fieldOf = (what: EventTarget | null) =>
  what instanceof Element
    ? what.closest<HTMLElement>('input, textarea, [contenteditable="true"]')
    : null;

/**
 * VS Code takes the keyboard by itself: when it opens, and when a box in it closes. Then what a
 * person writes in the assistant would go on inside the code. So while they write in a field of
 * Nexus, VS Code cannot take it (`inert`), until the mouse moves over it or they press Tab. If it
 * takes it anyway, the field gets it back, unless the person went there.
 */
export function useKeepKeyboard(frame: RefObject<HTMLIFrameElement | null>) {
  useEffect(() => {
    let field: HTMLElement | null = null;
    let isOver = false;
    let typedAt = -Infinity;
    let tabAt = -Infinity;
    const close = (isClosed: boolean) => {
      if (frame.current && frame.current.inert !== isClosed) frame.current.inert = isClosed;
    };
    const press = (event: Event) => {
      field = fieldOf(event.target);
      if (!field) close(false);
    };
    const focus = (event: Event) => {
      if (event.target === frame.current) return;
      field = fieldOf(event.target);
      close(field !== null);
    };
    const type = (event: KeyboardEvent) => {
      typedAt = performance.now();
      if (event.key !== 'Tab') return;
      tabAt = typedAt;
      close(false);
    };
    const move = (event: Event) => {
      // While it is closed, the mouse finds what is behind it.
      const behind = frame.current?.inert ? frame.current.parentElement : frame.current;
      isOver = behind !== null && event.target === behind;
      if (isOver) close(false);
    };
    const leave = () =>
      setTimeout(() => {
        if (!frame.current || document.activeElement !== frame.current) return;
        const now = performance.now();
        const wentThere = now - tabAt < TAB_MS || (isOver && now - typedAt > HAND_MS);
        if (!wentThere && field?.isConnected) field.focus();
        else field = null;
      });
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('focusin', focus, true);
    document.addEventListener('keydown', type, true);
    document.addEventListener('pointerover', move, true);
    document.addEventListener('pointermove', move, true);
    window.addEventListener('blur', leave);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('keydown', type, true);
      document.removeEventListener('pointerover', move, true);
      document.removeEventListener('pointermove', move, true);
      window.removeEventListener('blur', leave);
    };
  }, [frame]);
}
