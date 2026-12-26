import { useStyletron } from 'baseui';

import { Card, INK } from '../parts';
import { clock, dayOf, shortDay } from '../time';
import { TITLE } from './styles';

import type { Engine } from '../types';

/** Who changed what lately, the newest first. */
export function ChangesCard({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  const today = dayOf(engine.now);
  return (
    <Card label="Recent changes by people">
      <div className={css({ padding: '16px 20px 18px', fontSize: '14px', lineHeight: '20px' })}>
        <h2 className={css({ ...TITLE, paddingBottom: '10px' })}>Recent changes by people</h2>
        {!engine.changes.length && <span>Nobody has changed anything yet.</span>}
        <ul
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            margin: 0,
            padding: 0,
            listStyle: 'none',
          })}
        >
          {engine.changes.map(({ at, user, text }) => (
            <li
              key={`${at}/${user}/${text}`}
              className={css({
                display: 'grid',
                gridTemplateColumns: '56px minmax(0, 1fr)',
                gap: '10px',
              })}
            >
              <span className={css({ color: INK.soft, fontVariantNumeric: 'tabular-nums' })}>
                {dayOf(at) === today ? clock(at) : shortDay(dayOf(at))}
              </span>
              <span className={css({ overflowWrap: 'anywhere' })}>
                <strong>{user}</strong> {text.charAt(0).toLowerCase() + text.slice(1)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
