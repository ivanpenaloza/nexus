import { Fragment } from 'react';
import { useStyletron } from 'baseui';

import { TextLink } from '../components/text-link';
import { INK, LINE } from '../pipelines/parts';
import { LevelTag, NARROW, Quiet } from './bits';
import { tablePath } from './paths';
import { counted, daysWords, LEVELS } from './words';

import type { ReactNode } from 'react';
import type { Level, Named, TableDetail } from './types';

/** Where a table comes from, what it is now in each level, and what uses it. Left to right. */
export function Flow({ project, table }: { project: string; table: TableDetail }) {
  const [css] = useStyletron();
  const steps: { key: string; content: ReactNode; color?: string }[] = [
    {
      key: 'from',
      content: (
        <Step title="Comes from">
          {table.sources.length ? (
            <Names project={project} names={table.sources} />
          ) : (
            'Files that people upload'
          )}
        </Step>
      ),
    },
    ...(Object.keys(table.levels) as Level[]).map((level) => {
      const brief = table.levels[level];
      return {
        key: level,
        color: LEVELS[level].surface,
        content: (
          <Step title={<LevelTag level={level} />} label={LEVELS[level].name}>
            {brief ? (
              <>
                <strong>Version {brief.number}</strong>
                <br />
                {counted(brief.rows, 'row')}
                {level !== 'bronze' && table.days && (
                  <>
                    <br />
                    {daysWords(table.days)}
                  </>
                )}
              </>
            ) : (
              <Quiet>Nothing yet</Quiet>
            )}
          </Step>
        ),
      };
    }),
    {
      key: 'to',
      content: (
        <Step title="Used by">
          {table.used_by.length ? (
            <Names project={project} names={table.used_by} />
          ) : (
            <Quiet>Nothing yet</Quiet>
          )}
        </Step>
      ),
    },
  ];
  return (
    <div
      className={css({
        display: 'flex',
        alignItems: 'stretch',
        [NARROW]: { flexDirection: 'column', gap: '8px' },
      })}
    >
      {steps.map(({ key, content, color }, i) => (
        <Fragment key={key}>
          {i > 0 && (
            <svg
              aria-hidden
              width="40"
              height="20"
              viewBox="0 0 40 20"
              className={css({
                flexShrink: 0,
                alignSelf: 'center',
                [NARROW]: { display: 'none' },
              })}
            >
              <path
                d="M6 10H33M28 5l5 5-5 5"
                fill="none"
                stroke="#7F9EA8"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          <div
            className={css({
              flex: '1 1 0',
              minWidth: 0,
              padding: '14px 18px',
              border: `1px solid ${LINE}`,
              borderRadius: '14px',
              backgroundColor: '#FFFFFF',
              boxShadow: color ? `inset 4px 0 0 ${color}` : 'none',
              fontSize: '14px',
              lineHeight: '21px',
              color: INK.strong,
              overflowWrap: 'anywhere',
              fontVariantNumeric: 'tabular-nums',
            })}
          >
            {content}
          </div>
        </Fragment>
      ))}
    </div>
  );
}

function Step(props: { title: ReactNode; label?: string; children: ReactNode }) {
  const name = props.label ?? (typeof props.title === 'string' ? props.title : undefined);
  return (
    <div role="group" aria-label={name}>
      <div style={{ paddingBottom: 6, fontWeight: 600, color: INK.soft }}>{props.title}</div>
      {props.children}
    </div>
  );
}

function Names({ project, names }: { project: string; names: Named[] }) {
  return (
    <>
      {names.map(({ key, name }) => (
        <div key={key}>
          <TextLink to={tablePath(project, key)}>{name}</TextLink>
        </div>
      ))}
    </>
  );
}
