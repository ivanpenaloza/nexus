import { useStyletron } from 'baseui';

import { DataTable } from '../components/data-table';
import { SERIES } from '../theme/chart-colors';
import { Quiet, ShareBar } from './bits';
import { KINDS, shareWords } from './words';

import type { Column } from '../components/data-table';
import type { ColumnKind, ColumnRule, TableDetail, TableVersion } from './types';

type Line = { name: string; type: string; missing: number | null; rule?: ColumnRule };

/** The columns of a version, how much of each is missing, and what its rule asks for. */
export function ColumnsTable({ table, version }: { table: TableDetail; version: TableVersion }) {
  const rules = new Map(table.rules?.columns.map((rule) => [rule.name, rule]));
  const lines: Line[] = version.columns.map((column) => ({
    ...column,
    rule: rules.get(column.name),
  }));
  // Personal columns are not in silver, and people ask where they are.
  const personal: Line[] =
    version.layer === 'silver'
      ? [...rules.values()]
          .filter((rule) => rule.kind === 'personal')
          .map((rule) => ({ name: rule.name, type: 'personal', missing: null, rule }))
      : [];
  const columns: Column<Line>[] = [
    { header: 'Column', cell: (line) => <strong>{line.name}</strong> },
    { header: 'What it is', cell: (line) => kindOf(line, version) },
    {
      header: 'Missing',
      cell: ({ missing }) =>
        missing === null ? <Quiet>Stays in bronze</Quiet> : <Missing share={missing} />,
    },
    ...(rules.size ? [{ header: 'Rule', cell: (line: Line) => ruleWords(line.rule) }] : []),
  ];
  return (
    <DataTable
      caption={`Columns of version ${version.number}`}
      columns={columns}
      rows={[...lines, ...personal]}
      rowKey={(line) => line.name}
      maxHeight={lines.length > 10 ? '480px' : undefined}
    />
  );
}

function kindOf({ type, rule }: Line, { layer }: TableVersion): string {
  if (rule?.kind === 'id') return layer === 'silver' ? 'Customer, as a code' : 'Customer';
  // Bronze keeps everything as text, so there only the rule says what it is.
  const kind = layer === 'bronze' && rule ? rule.kind : type;
  return KINDS[kind as ColumnKind] ?? kind;
}

/** "Never empty, from 0 to 100" */
export function ruleWords(rule: ColumnRule | undefined): string {
  if (!rule) return '';
  const { least, most, required, kind, day_first } = rule;
  const limits =
    least !== null && most !== null
      ? `from ${least} to ${most}`
      : least !== null
        ? `${least} or more`
        : most !== null
          ? `${most} or less`
          : '';
  const words = [
    (required || kind === 'id') && 'never empty',
    limits,
    kind === 'day' && day_first && 'written as 31/12/2026',
  ]
    .filter(Boolean)
    .join(', ');
  return words && words[0].toUpperCase() + words.slice(1);
}

function Missing({ share }: { share: number }) {
  const [css] = useStyletron();
  if (!share) return <Quiet>None</Quiet>;
  return (
    <span
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(60px, 160px) auto',
        alignItems: 'center',
        justifyContent: 'start',
        gap: '10px',
      })}
    >
      <ShareBar share={share} color={SERIES[0]} />
      {shareWords(share)}
    </span>
  );
}
