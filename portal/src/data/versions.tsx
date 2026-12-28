import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { DataTable } from '../components/data-table';
import { formatDate } from '../components/format';
import { Problem } from '../components/layout';
import { TextLink } from '../components/text-link';
import { Copy } from '../pipelines/block/details-tab';
import { MarkedWord } from '../pipelines/marks';
import { INK, MONO } from '../pipelines/parts';
import { chosenPath } from '../pipelines/paths';
import { LevelTag, Quiet } from './bits';
import { SeeRows } from './first-rows';
import { useNewRulesOn } from './hooks';
import { tablePath } from './paths';
import { counted, daysWords, LEVELS, sizeWords } from './words';

import type { Column } from '../components/data-table';
import type { Level, TableDetail, TableVersion } from './types';

type Props = { project: string; table: TableDetail; canEdit: boolean };

/** Every version in each level, the newest one first. None is ever changed. */
export function Versions(props: Props) {
  const [css] = useStyletron();
  const { table } = props;
  const levels = Object.keys(table.levels) as Level[];
  const shown = levels.filter((level) => table.versions.some((one) => one.layer === level));
  return (
    <div className={css({ display: 'grid', gap: '22px', minWidth: 0 })}>
      {shown.map((level) => (
        <div key={level} className={css({ minWidth: 0 })}>
          {levels.length > 1 && (
            <h3
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                margin: '0 0 8px',
                fontSize: '15px',
                lineHeight: '22px',
              })}
            >
              <LevelTag level={level} /> {LEVELS[level].about}
            </h3>
          )}
          <OfLevel {...props} level={level} />
        </div>
      ))}
    </div>
  );
}

function OfLevel({ project, table, canEdit, level }: Props & { level: Level }) {
  const again = useNewRulesOn(project);
  const rows = table.versions.filter((version) => version.layer === level);
  const isBronze = level === 'bronze';
  // When each file has everything, an old one would not change the table: a newer one is in use.
  const newest = Math.max(
    ...table.versions.map(({ layer, number }) => (layer === 'silver' ? number : 0))
  );
  const canUseRules = (version: TableVersion) =>
    !version.same_rules && (table.rules?.adds || version.number >= newest);
  const canClean = isBronze && canEdit && rows.some(canUseRules);
  const columns: Column<TableVersion>[] = [
    {
      header: 'Version',
      cell: (version) => (
        <>
          <strong style={{ whiteSpace: 'nowrap' }}>Version {version.number}</strong>
          {version.is_current && !isBronze && (
            <div style={{ whiteSpace: 'nowrap' }}>
              <MarkedWord name="finished" word="In use" />
            </div>
          )}
          {isBronze && version.detail.filename && (
            <div style={{ overflowWrap: 'anywhere' }}>{version.detail.filename}</div>
          )}
          {isBronze && version.state !== 'ready' && <NotClean version={version} />}
        </>
      ),
    },
    {
      header: 'Rows',
      align: 'right',
      narrow: true,
      cell: (version) => version.rows.toLocaleString('en-US'),
    },
    isBronze
      ? {
          header: 'Bad rows',
          align: 'right',
          narrow: true,
          cell: ({ detail }) => detail.quarantine?.rows.toLocaleString('en-US') ?? '',
        }
      : {
          header: 'Days it covers',
          cell: ({ detail }) => daysWords(detail.days),
        },
    ...(level === 'gold' || level === 'training'
      ? [
          {
            header: 'Made from',
            cell: (version: TableVersion) => <Sources project={project} version={version} />,
          },
        ]
      : []),
    {
      header: isBronze ? 'Uploaded' : 'Made',
      cell: (version) => (
        <>
          <div style={{ whiteSpace: 'nowrap' }}>{formatDate(version.created_at)}</div>
          <Quiet>{version.created_by}</Quiet>
          {version.run && (
            <div style={{ whiteSpace: 'nowrap' }}>
              <TextLink to={chosenPath(project, version.run.pipeline, version.run.number)}>
                {isBronze ? 'Cleaned in' : 'Made in'} run {version.run.number}
              </TextLink>
            </div>
          )}
        </>
      ),
    },
    { header: 'Where it is', cell: (version) => <Address version={version} /> },
    ...(canClean
      ? [
          {
            header: 'Rules',
            screenOnly: true,
            cell: (version: TableVersion) =>
              version.same_rules ? (
                <Quiet>Those of now</Quiet>
              ) : !canUseRules(version) ? (
                <Quiet>A newer file is in use</Quiet>
              ) : (
                <Button
                  size="mini"
                  kind="secondary"
                  aria-label={`Use the new rules on version ${version.number}`}
                  disabled={again.isPending}
                  onClick={() => again.mutate({ table: table.key, number: version.number })}
                >
                  Use the new rules
                </Button>
              ),
          },
        ]
      : []),
    ...(canEdit && !isBronze
      ? [
          {
            header: 'Look inside',
            screenOnly: true,
            narrow: true,
            cell: (version: TableVersion) => (
              <SeeRows
                project={project}
                table={table.key}
                number={version.number}
                layer={level}
                label={`See the first rows of version ${version.number}`}
              >
                See the first rows
              </SeeRows>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      {again.error ? <Problem error={again.error} /> : null}
      <DataTable
        caption={`Versions in ${LEVELS[level].name.toLowerCase()}`}
        columns={columns}
        rows={rows}
        rowKey={(version) => version.number}
        maxHeight={rows.length > 6 ? '460px' : undefined}
      />
      {canClean && (
        <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: '18px', color: INK.soft }}>
          Using the new rules cleans the same file again as a new version. The old one stays as it
          is.
        </p>
      )}
    </>
  );
}

function NotClean({ version }: { version: TableVersion }) {
  if (version.state === 'moving') return <MarkedWord name="running" word="Being cleaned" />;
  return (
    <>
      <MarkedWord name="failed" word="Not in silver" />
      {version.problem && <div style={{ color: '#8A0031' }}>{version.problem}</div>}
    </>
  );
}

function Sources({ project, version }: { project: string; version: TableVersion }) {
  return (
    <>
      {version.sources.map((source) => (
        <div key={`${source.key}/${source.number}`}>
          <TextLink to={tablePath(project, source.key)}>{source.name}</TextLink>,{' '}
          <span style={{ whiteSpace: 'nowrap' }}>version {source.number}</span>
        </div>
      ))}
    </>
  );
}

/** Its folder in the storage, and what proves that the files are the same ones. */
function Address({ version }: { version: TableVersion }) {
  const [css] = useStyletron();
  const { address, fingerprint, bytes, number, layer } = version;
  const code = css({ fontFamily: MONO, fontSize: '12px', overflowWrap: 'anywhere' });
  const which = `${layer} version ${number}`;
  return (
    <div className={css({ display: 'grid', minWidth: '220px', lineHeight: '18px' })}>
      <span>
        <code className={code}>{address}</code> <Copy name={`address of ${which}`} text={address} />
      </span>
      <span className={css({ color: INK.soft })}>
        SHA-256 <code className={code}>{fingerprint.slice(0, 12)}</code>{' '}
        <Copy name={`SHA-256 of ${which}`} text={fingerprint} /> {sizeWords(bytes)}
      </span>
    </div>
  );
}

/** "3 versions are kept" */
export const versionsWords = (table: TableDetail) =>
  `${counted(new Set(table.versions.map((one) => one.number)).size, 'version')} kept. A version never changes: new data makes a new one.`;
