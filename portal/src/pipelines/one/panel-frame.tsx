import { useEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { MarkedWord } from '../marks';
import { INK, LINE } from '../parts';
import { FOCUS, PADDING, PlainButton, WIDE } from './ui';

import type { KeyboardEvent, ReactNode } from 'react';
import type { MarkName } from '../marks';

export type PanelTab = { id: string; label: string; body: () => ReactNode };
export type Step = { label: string; onClick?: () => void };

/** Where the choice is, its name and state, what can be done with it, and its tabs. */
export function PanelFrame(props: {
  steps: Step[];
  title: string;
  state?: { mark: MarkName; word: string };
  actions?: ReactNode;
  tabs: PanelTab[];
  tab?: string;
  onTab: (tab: string) => void;
}) {
  const [css] = useStyletron();
  const list = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const { tabs, title } = props;
  const on = tabs.find((tab) => tab.id === props.tab) ?? tabs[0];

  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [title, on.id]);

  const handleKey = (event: KeyboardEvent) => {
    const at = tabs.indexOf(on);
    const next = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    props.onTab(tabs[next].id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <>
      <div className={css({ flex: 'none', padding: `10px ${PADDING}px 6px` })}>
        <Steps steps={props.steps} />
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px 12px',
            minHeight: '40px',
          })}
        >
          <h2
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '2px 12px',
              margin: 0,
              fontSize: '20px',
              lineHeight: '26px',
              color: INK.strong,
            })}
          >
            {title}
            {props.state && (
              <span
                className={css({ display: 'inline-flex', fontSize: '14px', lineHeight: '20px' })}
              >
                <MarkedWord name={props.state.mark} word={props.state.word} />
              </span>
            )}
          </h2>
          {props.actions && (
            <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
              {props.actions}
            </div>
          )}
        </div>
      </div>
      <div
        ref={list}
        role="tablist"
        aria-label="About what is chosen"
        onKeyDown={handleKey}
        className={css({
          flex: 'none',
          display: 'flex',
          gap: '0 15px',
          padding: `0 ${PADDING}px`,
          overflowX: 'auto',
          borderBottom: `1px solid ${LINE}`,
        })}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={tab === on}
            aria-controls="tab-body"
            tabIndex={tab === on ? 0 : -1}
            onClick={() => props.onTab(tab.id)}
            className={css({
              flex: 'none',
              border: 0,
              borderBottom: `3px solid ${tab === on ? '#FF1B44' : 'transparent'}`,
              padding: '10px 1px 8px',
              backgroundColor: 'transparent',
              fontFamily: 'inherit',
              fontSize: '15px',
              fontWeight: 600,
              cursor: 'pointer',
              color: tab === on ? INK.strong : INK.soft,
              ':hover': { color: INK.strong },
              ':focus-visible': { ...FOCUS, outlineOffset: '-3px' },
            })}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        ref={body}
        id="tab-body"
        role="tabpanel"
        aria-labelledby={`tab-${on.id}`}
        className={css({ [WIDE]: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto' } })}
      >
        {on.body()}
      </div>
    </>
  );
}

/** From "All runs" down to the choice. */
function Steps({ steps }: { steps: Step[] }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '0 8px',
        minHeight: '26px',
        fontSize: '14px',
        lineHeight: '20px',
        color: INK.soft,
      })}
    >
      {steps.map((step, index) => (
        <span
          key={step.label}
          className={css({ display: 'inline-flex', alignItems: 'center', gap: '8px' })}
        >
          {index > 0 && <Chevron />}
          {step.onClick ? (
            <PlainButton onClick={step.onClick}>{step.label}</PlainButton>
          ) : (
            step.label
          )}
        </span>
      ))}
    </div>
  );
}

export function Chevron() {
  return (
    <svg
      aria-hidden
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="#6E858D"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 2l4 4-4 4" />
    </svg>
  );
}
