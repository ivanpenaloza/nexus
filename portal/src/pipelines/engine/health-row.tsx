import { useState } from 'react';
import { useStyletron } from 'baseui';

import { MarkedWord } from '../marks';
import { LINE } from '../parts';
import { Disclosure } from './disclosure';
import { factsOf, lastSign, PARTS, stateOf, stretchesOf } from './health';
import {
  CAPTION,
  CHART,
  LEFT,
  PAIRED_CHART,
  PAIRED_ROW,
  RED_DASHES,
  RIGHT,
  UNKNOWN,
} from './styles';
import { NowLine } from './time-line';
import { ms, position } from './timeline';

import type { Engine, EnginePart } from '../types';
import type { Stretch } from './health';
import type { Span } from './timeline';

export const HEALTHY = '#1B8A5A';
const COLORS: Record<Stretch['state'], string> = {
  ok: HEALTHY,
  down: RED_DASHES,
  unknown: UNKNOWN,
};

/** One part of the engine: when it was well, how it is now, and more about it on demand. */
export function HealthRow(props: { part: EnginePart; engine: Engine; span: Span }) {
  const [css] = useStyletron();
  const [isOpen, setIsOpen] = useState(false);
  const { part, engine, span } = props;
  const { mark, word } = stateOf(part, engine);
  const clipped = (at: number) => Math.min(100, Math.max(0, position(at, span)));
  return (
    <div
      className={css(
        part.name === 'mlflow' ? { ...PAIRED_ROW, borderTopWidth: '3px' } : PAIRED_ROW
      )}
    >
      <div className={css({ ...LEFT, paddingTop: '8px', paddingBottom: '10px' })}>
        <Disclosure isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)}>
          {PARTS[part.name].title}
        </Disclosure>
        <div className={css({ ...CAPTION, paddingLeft: '20px' })}>{PARTS[part.name].what}</div>
      </div>
      <div className={css({ ...CHART, ...PAIRED_CHART, minHeight: '26px' })}>
        {stretchesOf(part, engine).map((stretch) => {
          const [from, to] = [clipped(stretch.from), clipped(stretch.to)];
          if (to <= from) return null;
          return (
            <span
              key={stretch.from}
              aria-hidden
              className={css({
                position: 'absolute',
                top: '50%',
                left: `${from}%`,
                width: `${to - from}%`,
                minWidth: '3px',
                height: '8px',
                marginTop: '-4px',
                background: COLORS[stretch.state],
              })}
            />
          );
        })}
        <NowLine now={ms(engine.now)} span={span} />
      </div>
      <div className={css(RIGHT)}>
        <MarkedWord name={mark} word={word} />
        <span className={css({ ...CAPTION, fontVariantNumeric: 'tabular-nums' })}>
          {lastSign(part, engine)}
        </span>
      </div>
      {isOpen && (
        <dl
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))',
            gap: '14px 24px',
            margin: 0,
            padding: '14px 20px 16px 40px',
            borderTop: `1px solid ${LINE}`,
            backgroundColor: '#F6FAFB',
            gridColumn: '1 / -1',
            order: 2,
          })}
        >
          {factsOf(part, engine).map((fact) => (
            <div key={fact.name}>
              <dt className={css(CAPTION)}>{fact.name}</dt>
              <dd
                className={css({
                  margin: 0,
                  fontSize: '14px',
                  lineHeight: '20px',
                  fontWeight: 600,
                })}
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
