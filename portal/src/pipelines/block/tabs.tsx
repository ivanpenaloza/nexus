import { useRef } from 'react';
import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK, LINE } from '../parts';

import type { KeyboardEvent, ReactNode } from 'react';

/** Tabs of a card. The arrow keys move between them. */
export function Tabs<T extends string>(props: {
  label: string;
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (tab: T) => void;
  children: ReactNode;
}) {
  const [css] = useStyletron();
  const list = useRef<HTMLDivElement>(null);
  const { tabs, value, onChange } = props;
  const handleKey = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(tabs[next].id);
    list.current?.querySelectorAll('button')[next].focus();
  };
  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={props.label}
        className={css({
          display: 'flex',
          gap: '26px',
          padding: '0 24px',
          overflowX: 'auto',
          borderTop: `1px solid ${LINE}`,
          borderBottom: `1px solid ${LINE}`,
          '@media (max-width: 760px)': { gap: '18px', padding: '0 16px' },
        })}
      >
        {tabs.map((tab, i) => {
          const isOn = tab.id === value;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isOn}
              aria-controls="block-panel"
              tabIndex={isOn ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(event) => handleKey(event, i)}
              className={css({
                flexShrink: 0,
                padding: '14px 4px 11px',
                border: 0,
                borderBottom: `3px solid ${isOn ? NEXUS_PALETTE.red : 'transparent'}`,
                backgroundColor: 'transparent',
                color: isOn ? NEXUS_PALETTE.teal800 : INK.soft,
                fontFamily: 'inherit',
                fontSize: '15px',
                fontWeight: 600,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                ':focus-visible': {
                  outline: `3px solid ${NEXUS_PALETTE.teal500}`,
                  outlineOffset: '-3px',
                },
              })}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id="block-panel" aria-labelledby={`tab-${value}`}>
        {props.children}
      </div>
    </>
  );
}
