import { useStyletron } from 'baseui';

import { INK } from '../parts';

import type { ReactNode } from 'react';
import type { RunRow } from '../types';

const CHOSEN = '#E1EFF1';

/** A name at the left and one narrow column for each run. */
export function Row(props: {
  label: ReactNode;
  runs: RunRow[];
  chosen: number;
  isStrong?: boolean;
  role?: 'row';
  render: (run: RunRow, index: number) => ReactNode;
}) {
  const [css] = useStyletron();
  return (
    <div role={props.role} className={css({ display: 'flex' })}>
      <span
        role={props.role && 'rowheader'}
        title={typeof props.label === 'string' ? props.label : undefined}
        className={css({
          flex: '1 1 0',
          alignSelf: 'end',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: props.role ? '14px' : '13px',
          lineHeight: props.role ? '30px' : '18px',
          fontWeight: props.isStrong ? 700 : 400,
          color: props.isStrong ? INK.strong : INK.soft,
        })}
      >
        {props.label}
      </span>
      {props.runs.map((run, i) => (
        <span
          key={run.number}
          role={props.role && 'gridcell'}
          className={css({
            flex: '0 0 24px',
            textAlign: 'center',
            backgroundColor: run.number === props.chosen ? CHOSEN : 'transparent',
            // On a phone the names need the room of the oldest run.
            ...(i === 0 && props.runs.length > 9 && run.number !== props.chosen
              ? { '@media (max-width: 480px)': { display: 'none' } }
              : {}),
          })}
        >
          {props.render(run, i)}
        </span>
      ))}
    </div>
  );
}

/** One bar for each run, with an optional line for what is usual. */
export function Bars(props: {
  runs: RunRow[];
  chosen: number;
  height: number;
  label: ReactNode;
  /** A dashed line, as a share of the height. */
  line?: number;
  heightOf: (run: RunRow) => number;
  colorOf: (run: RunRow) => string;
  titleOf: (run: RunRow) => string;
}) {
  return (
    <div style={{ paddingTop: 10, borderBottom: '1px solid #A9BEC5' }}>
      <Row
        runs={props.runs}
        chosen={props.chosen}
        label={props.label}
        render={(run) => {
          const share = props.heightOf(run);
          return (
            <span
              title={props.titleOf(run)}
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                height: props.height + 4,
              }}
            >
              <span
                role="img"
                aria-label={props.titleOf(run)}
                style={{
                  width: 14,
                  height: share ? Math.max(2, share * props.height) : 0,
                  borderRadius: '3px 3px 0 0',
                  backgroundColor: props.colorOf(run),
                }}
              />
              {props.line !== undefined && (
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: props.line * props.height,
                    borderTop: `1.5px dashed ${INK.strong}`,
                  }}
                />
              )}
            </span>
          );
        }}
      />
    </div>
  );
}
