import { useStyletron } from 'baseui';

import { formatOn, shareOf, valueOf } from './recipe';

import type { ReactNode } from 'react';
import type { Axis, Relation, Tried } from './recipe';

const BETTER_UP = '#257de0';
const BETTER_DOWN = '#f47230';
const WEAK = '#b9c6ca';

function Row(props: { label: string; children: ReactNode; end: string }) {
  const [css, theme] = useStyletron();
  return (
    <li
      className={css({
        ...theme.typography.ParagraphSmall,
        display: 'grid',
        gridTemplateColumns: 'minmax(90px, 130px) minmax(0, 1fr) minmax(56px, 110px)',
        // On a phone the bar goes below its name, or it would be too short to read.
        '@media (max-width: 600px)': { gridTemplateColumns: 'minmax(0, 1fr) auto', rowGap: 0 },
        alignItems: 'center',
        gap: theme.sizing.scale500,
        minHeight: '38px',
      })}
    >
      <span className={css({ overflow: 'hidden', textOverflow: 'ellipsis' })} title={props.label}>
        {props.label}
      </span>
      <div
        className={css({
          display: 'grid',
          '@media (max-width: 600px)': { gridColumn: '1 / -1', gridRow: 2 },
        })}
      >
        {props.children}
      </div>
      <strong className={css({ fontVariantNumeric: 'tabular-nums' })}>{props.end}</strong>
    </li>
  );
}

function Rows({ label, children }: { label: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <ul aria-label={label} className={css({ listStyle: 'none', margin: 0, padding: 0 })}>
      {children}
    </ul>
  );
}

/** For each setting, the part of its axis that the passing runs use. */
export function InCommon({ settings, passing }: { settings: Axis[]; passing: Tried[] }) {
  const [css] = useStyletron();
  const bar = { position: 'absolute', top: '7px', height: '10px', borderRadius: '5px' } as const;
  return (
    <Rows label="The range of each setting in the passing runs">
      {settings.map((axis) => {
        const values = passing.flatMap((run) => valueOf(axis, run) ?? []);
        const [low, high] = [Math.min(...values), Math.max(...values)];
        const left = (value: number) => `${shareOf(axis, value) * 100}%`;
        const range =
          low === high ? formatOn(axis, low) : `${formatOn(axis, low)} to ${formatOn(axis, high)}`;
        return (
          <Row key={axis.key} label={axis.label} end={values.length ? range : 'No runs'}>
            <span className={css({ position: 'relative', height: '24px', margin: '0 5px' })}>
              <span
                className={css({ ...bar, left: '-5px', right: '-5px', background: '#DAE9EE' })}
              />
              {values.length > 0 && (
                <span
                  className={css({ ...bar, background: '#A0D6E2' })}
                  style={{
                    left: `calc(${left(low)} - 5px)`,
                    right: `calc(${(1 - shareOf(axis, high)) * 100}% - 5px)`,
                  }}
                />
              )}
              {values.map((value, i) => (
                <span
                  key={i}
                  className={css({
                    position: 'absolute',
                    top: '8px',
                    width: '8px',
                    height: '8px',
                    marginLeft: '-4px',
                    borderRadius: '50%',
                    background: '#003746',
                    opacity: 0.75,
                  })}
                  style={{ left: left(value) }}
                />
              ))}
            </span>
          </Row>
        );
      })}
    </Rows>
  );
}

/** For each setting, whether more or less of it goes with a better KPI, and how much. */
export function Relations({ relations }: { relations: Relation[] }) {
  const [css, theme] = useStyletron();
  return (
    <>
      <Rows label="How much each setting goes with the KPI">
        {relations.map(({ axis, strength, size }) => {
          const color = size === 'weak' ? WEAK : strength > 0 ? BETTER_UP : BETTER_DOWN;
          const length = `${Math.max(1, Math.abs(strength) * 50)}%`;
          const words = size === 'weak' ? 'weak' : `${size}, ${strength > 0 ? 'higher' : 'lower'}`;
          return (
            <Row key={axis.key} label={axis.label} end={words}>
              <span className={css({ position: 'relative', height: '38px' })}>
                <span
                  className={css({
                    position: 'absolute',
                    left: '50%',
                    top: 0,
                    bottom: 0,
                    width: '1px',
                    background: '#8a9ba1',
                  })}
                />
                <span
                  className={css({
                    position: 'absolute',
                    top: '8px',
                    height: '22px',
                    borderRadius: '4px',
                  })}
                  style={{
                    background: color,
                    width: length,
                    ...(strength < 0 ? { right: '50%' } : { left: '50%' }),
                  }}
                />
              </span>
            </Row>
          );
        })}
      </Rows>
      <div
        className={css({
          ...theme.typography.ParagraphXSmall,
          display: 'flex',
          justifyContent: 'space-between',
          gap: theme.sizing.scale500,
          color: theme.colors.contentSecondary,
          marginTop: theme.sizing.scale300,
        })}
      >
        <span>← Lower setting is better</span>
        <span>Higher setting is better →</span>
      </div>
    </>
  );
}
