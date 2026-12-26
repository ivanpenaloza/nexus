import { useEffect, useState } from 'react';

import type { Size } from './place';

/**
 * What can be seen of the page now. The scroll bar comes and goes with the length of each page
 * and the window says nothing about it, so the page itself is watched. On a phone, the keyboard
 * also takes its part.
 */
export function useScreenSize(): Size {
  const [size, setSize] = useState(read);
  useEffect(() => {
    const change = () =>
      setSize((before) => {
        const now = read();
        return before.width === now.width && before.height === now.height ? before : now;
      });
    const page = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(change);
    page?.observe(document.documentElement);
    window.addEventListener('resize', change);
    window.visualViewport?.addEventListener('resize', change);
    return () => {
      page?.disconnect();
      window.removeEventListener('resize', change);
      window.visualViewport?.removeEventListener('resize', change);
    };
  }, []);
  return size;
}

function read(): Size {
  const seen = window.visualViewport;
  // While the page is enlarged with two fingers, the symbol stays where it was on it.
  const height = seen && seen.scale === 1 ? Math.round(seen.height) : 0;
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: Math.min(height || window.innerHeight, window.innerHeight),
  };
}
