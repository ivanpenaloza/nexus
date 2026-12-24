import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import { formatCount } from '../../../components/format';
import {
  CHOSEN_COLOR,
  CHOSEN_FILL,
  COUNTRY_COLOR,
  HATCH_CSS,
  HOVER_FILL,
  LIMIT_COLOR,
  Status,
} from '../marks';
import { share } from '../scale';

import type { StateRow } from '../places';
import type { Axis } from '../scale';

type SortKey = 'name' | 'value' | 'events' | 'rows';
type Sort = { key: SortKey; isAscending: boolean };

function sorted(rows: StateRow[], { key, isAscending }: Sort): StateRow[] {
  const sign = isAscending ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [a[key], b[key]];
    if (typeof x === 'string' && typeof y === 'string') return sign * x.localeCompare(y, 'es');
    // A state without a value is always at the end.
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return sign * (Number(x) - Number(y));
  });
}

type Props = {
  title: string;
  note: string;
  valueHeader: string;
  rows: StateRow[];
  chosen: string;
  hovered: string | undefined;
  /** Whether low values come first until the person chooses another order. */
  isLowFirst: boolean;
  axis: Axis | undefined;
  /** The word beside a state that misses the limit. */
  missLabel: string;
  lines: { at: number; kind: 'limit' | 'country' | 'zero' }[];
  valueFor: (row: StateRow) => string;
  dotFor: (row: StateRow) => string;
  onChoose: (code: string) => void;
  onHover: (code: string | undefined) => void;
};

/** Every state with its value: the same facts as the map, for reading and sorting. */
export function StateTable(props: Props) {
  const [css, theme] = useStyletron();
  const scroller = useRef<HTMLDivElement>(null);
  const [chosenSort, setSort] = useState<Sort>();
  const sort = chosenSort ?? { key: 'value' as const, isAscending: props.isLowFirst };
  const { axis, chosen } = props;
  const hasEvents = props.rows.some((r) => r.events !== null);

  // Brings the chosen row into view inside the table only; the page itself stays still.
  useEffect(() => {
    const box = scroller.current;
    const row = box?.querySelector<HTMLElement>(`[data-row="${chosen}"]`);
    if (!box || !row) return;
    const header = 40;
    if (row.offsetTop - header < box.scrollTop) box.scrollTop = row.offsetTop - header;
    const end = row.offsetTop + row.offsetHeight;
    if (end > box.scrollTop + box.clientHeight) box.scrollTop = end - box.clientHeight;
  }, [chosen]);

  const cell = {
    height: '38px',
    padding: '0 8px',
    borderBottom: `1px solid ${theme.colors.borderOpaque}`,
    textAlign: 'left',
    whiteSpace: 'nowrap',
    ':first-child': { paddingLeft: '20px' },
    ':last-child': { paddingRight: '20px' },
  } as const;
  const number = { ...cell, textAlign: 'right' } as const;
  const hiddenWhenSmall = { '@media (max-width: 760px)': { display: 'none' } };
  const hiddenOnPhones = { '@media (max-width: 560px)': { display: 'none' } };
  const plainButton = {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    minHeight: '36px',
    cursor: 'pointer',
    fontFamily: 'inherit',
    ':focus-visible': { outline: `3px solid ${CHOSEN_COLOR}`, outlineOffset: '1px' },
  } as const;

  const header = (key: SortKey, label: string, style: object = {}) => {
    const isOn = sort.key === key;
    const isUp = isOn && sort.isAscending;
    return (
      <th
        scope="col"
        aria-sort={isOn ? (isUp ? 'ascending' : 'descending') : 'none'}
        className={css({ ...(key === 'name' ? cell : number), ...style })}
      >
        <button
          type="button"
          onClick={() => setSort({ key, isAscending: isOn ? !isUp : key === 'name' })}
          className={css({
            ...plainButton,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '13px',
            fontWeight: 600,
            color: '#3D5C65',
            ':hover': { color: theme.colors.contentPrimary },
          })}
        >
          {label}
          <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" opacity={isOn ? 1 : 0.3}>
            <path d={isUp ? 'M5 2l4 6H1z' : 'M5 8L1 2h8z'} fill="#003746" />
          </svg>
        </button>
      </th>
    );
  };

  return (
    <div
      className={css({
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        '@media (max-width: 1180px)': { position: 'static' },
      })}
    >
      <div className={css({ padding: '16px 20px 6px' })}>
        <h3 className={css({ ...theme.typography.LabelLarge, fontWeight: 700, margin: 0 })}>
          {props.title}
        </h3>
        <p
          className={css({
            margin: '2px 0 0',
            fontSize: '13px',
            lineHeight: '19px',
            color: '#3D5C65',
          })}
        >
          {props.note}
        </p>
      </div>
      <div
        ref={scroller}
        className={css({
          position: 'relative',
          flex: '1 1 auto',
          minHeight: 0,
          overflow: 'auto',
          '@media (max-width: 1180px)': { maxHeight: '520px' },
        })}
      >
        <table
          className={css({
            width: '100%',
            borderCollapse: 'separate',
            borderSpacing: 0,
            fontSize: '14px',
            fontVariantNumeric: 'tabular-nums',
          })}
        >
          <caption className={css({ position: 'absolute', left: '-10000px' })}>
            {props.title}, by state
          </caption>
          <thead
            className={css({
              position: 'sticky',
              top: 0,
              zIndex: 1,
              backgroundColor: theme.colors.backgroundPrimary,
              color: '#3D5C65',
              fontSize: '13px',
            })}
          >
            <tr>
              {header('name', 'State')}
              {header('value', props.valueHeader)}
              <th
                scope="col"
                aria-label="Place on the scale"
                className={css({ ...cell, ...hiddenOnPhones, width: '32%', fontWeight: 500 })}
              >
                {axis && (
                  <svg aria-hidden width="100%" height="18" overflow="visible" display="block">
                    {axis.ticks.map((tick, i) => (
                      <text
                        key={tick.at}
                        x={`${share(axis, tick.at)}%`}
                        y="13"
                        fontSize="13"
                        fill="#3D5C65"
                        textAnchor={
                          i === 0 ? 'start' : i === axis.ticks.length - 1 ? 'end' : 'middle'
                        }
                      >
                        {tick.label}
                      </text>
                    ))}
                  </svg>
                )}
              </th>
              {hasEvents && header('events', 'Events')}
              {header('rows', 'Records', hasEvents ? hiddenWhenSmall : {})}
            </tr>
          </thead>
          <tbody>
            {sorted(props.rows, sort).map((row) => {
              const isChosen = row.code === chosen;
              const isHovered = row.code === props.hovered;
              return (
                <tr
                  key={row.code}
                  data-row={row.code}
                  onClick={() => props.onChoose(row.code)}
                  onMouseEnter={() => props.onHover(row.code)}
                  onMouseLeave={() => props.onHover(undefined)}
                  className={css({ cursor: 'pointer' })}
                  style={{
                    backgroundColor: isHovered
                      ? HOVER_FILL
                      : isChosen
                        ? CHOSEN_FILL
                        : 'transparent',
                    boxShadow: isChosen ? `inset 0 0 0 2px ${CHOSEN_COLOR}` : 'none',
                  }}
                >
                  <th scope="row" className={css(cell)}>
                    <button
                      type="button"
                      aria-pressed={isChosen}
                      className={css({
                        ...plainButton,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '14px',
                        fontWeight: 600,
                        color: theme.colors.contentPrimary,
                      })}
                    >
                      {row.name}
                      {row.missesLimit && (
                        <Status kind="warning" plain>
                          {props.missLabel}
                        </Status>
                      )}
                    </button>
                  </th>
                  <td className={css({ ...number, fontWeight: 700 })}>
                    {row.status === 'measured' ? (
                      props.valueFor(row)
                    ) : (
                      <span
                        className={css({ fontSize: '13px', fontWeight: 600, color: '#3D5C65' })}
                      >
                        {props.valueFor(row)}
                      </span>
                    )}
                  </td>
                  <td className={css({ ...cell, ...hiddenOnPhones })}>
                    {axis && row.value !== null && (
                      <svg aria-hidden width="100%" height="24" overflow="visible" display="block">
                        {props.lines.map((line) => (
                          <line
                            key={line.kind}
                            x1={`${share(axis, line.at)}%`}
                            x2={`${share(axis, line.at)}%`}
                            y1="-7"
                            y2="31"
                            stroke={line.kind === 'limit' ? LIMIT_COLOR : COUNTRY_COLOR}
                            strokeDasharray={line.kind === 'limit' ? '3 3' : undefined}
                          />
                        ))}
                        <circle
                          cx={`${share(axis, row.value)}%`}
                          cy="12"
                          r="5"
                          fill={props.dotFor(row)}
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                      </svg>
                    )}
                    {row.status === 'few' && (
                      <div
                        aria-hidden
                        className={css({
                          height: '12px',
                          borderRadius: '3px',
                          backgroundImage: HATCH_CSS,
                        })}
                      />
                    )}
                  </td>
                  {hasEvents && (
                    <td className={css({ ...number, color: '#3D5C65' })}>
                      {row.events === null ? '' : formatCount(row.events)}
                    </td>
                  )}
                  <td
                    className={css({
                      ...number,
                      color: '#3D5C65',
                      ...(hasEvents ? hiddenWhenSmall : {}),
                    })}
                  >
                    {row.rows === null ? '' : formatCount(row.rows)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
