import { useStyletron } from 'baseui';

import { TextLink } from '../../components/text-link';
import { tablePath } from '../../data/paths';
import { Mark } from '../../pipelines/marks';
import { INK, LINE } from '../../pipelines/parts';
import { chosenPath } from '../../pipelines/paths';

import type { Details as About } from './words';

/** What the pressed card is, some facts, and what Nexus checks about it. */
export function Details({ project, about }: { project: string; about: About }) {
  const [css] = useStyletron();
  return (
    <section
      aria-label="Details"
      aria-live="polite"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))',
        gap: '14px 40px',
        marginTop: '8px',
        padding: '18px 22px',
        border: `1px solid ${LINE}`,
        borderRadius: '16px',
        backgroundColor: '#FFFFFF',
        fontSize: '15px',
        lineHeight: '22px',
        overflowWrap: 'anywhere',
      })}
    >
      <div>
        <p className={css({ margin: 0, fontSize: '14px', color: INK.soft })}>{about.kind}</p>
        <h2 className={css({ margin: 0, fontSize: '18px', lineHeight: '24px' })}>{about.name}</h2>
        <p className={css({ margin: '6px 0 0' })}>{about.about}</p>
        {about.table && (
          <p className={css({ margin: '6px 0 0' })}>
            <TextLink to={tablePath(project, about.table)}>Open the table</TextLink>
          </p>
        )}
        {about.pipeline && (
          <p className={css({ margin: '6px 0 0' })}>
            <TextLink to={chosenPath(project, about.pipeline.key, about.pipeline.run)}>
              See how it was made: steps, log and code
            </TextLink>
          </p>
        )}
      </div>
      <dl className={css({ display: 'grid', alignContent: 'start', gap: '5px', margin: 0 })}>
        {about.facts.map(([name, value]) => (
          <div key={name} className={css({ display: 'flex', gap: '12px' })}>
            <dt className={css({ flexShrink: 0, width: '120px', color: INK.soft })}>{name}</dt>
            <dd className={css({ margin: 0, fontWeight: 600 })}>{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <b>What Nexus checks</b>
        <ul
          className={css({
            display: 'grid',
            gap: '4px',
            margin: '4px 0 0',
            padding: 0,
            listStyle: 'none',
          })}
        >
          {about.checks.map((check) => (
            <li key={check} className={css({ display: 'flex', alignItems: 'center', gap: '8px' })}>
              <Mark name="finished" />
              {check}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
