import { useState } from 'react';

import { formatCount } from '../../components/format';
import { Loaded } from '../../components/layout';
import { Cell, Table, TextButton } from '../control/ui';
import { listed } from '../control/words';
import { useBlockTable } from '../hooks';
import { Code, INK } from '../parts';
import { Pad } from './pad';

import type { ReactNode } from 'react';
import type { BlockDetail, PipelineDetail, Port } from '../types';

type Props = { detail: PipelineDetail; data: BlockDetail };

/** The files a block read and wrote. This is where Airflow would show XCom. */
export function DataTab({ detail, data }: Props) {
  const block = data.info.id;
  const readersOf = (port: Port) => {
    const ids = detail.connections
      .filter((one) => one.from === block && one.output === port.name)
      .map((one) => one.to);
    return listed(detail.blocks.filter((one) => ids.includes(one.id)).map((one) => one.title));
  };
  return (
    <Pad
      note={`Blocks hand files to each other. This is where Airflow would show XCom.${
        detail.role === 'viewer' ? ' Only editors can see records.' : ''
      }`}
    >
      <Ports
        title="Came in"
        who="Made by"
        empty="This block reads nothing from other blocks."
        ports={data.inputs}
        whoOf={(port) => port.from?.title ?? ''}
      />
      <Ports
        title="Went out"
        who="Read by"
        empty="Nothing was saved."
        ports={data.outputs}
        whoOf={readersOf}
        renderRows={
          detail.role === 'viewer'
            ? undefined
            : (port) => (
                <FirstRows
                  key={`${data.run.number}/${block}/${port.name}`}
                  detail={detail}
                  run={data.run.number}
                  block={block}
                  output={port.name}
                />
              )
        }
      />
    </Pad>
  );
}

const KINDS: Record<Port['kind'], string> = { table: 'Table', model: 'Model', report: 'Report' };

function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function Ports(props: {
  title: string;
  who: string;
  empty: string;
  ports: Port[];
  whoOf: (port: Port) => string;
  renderRows?: (port: Port) => ReactNode;
}) {
  const { title, ports, renderRows } = props;
  return (
    <section aria-label={title}>
      <h3 style={{ margin: 0, fontSize: 15, lineHeight: '22px' }}>{title}</h3>
      {ports.length === 0 ? (
        <p style={{ margin: '4px 0 0', color: INK.soft }}>{props.empty}</p>
      ) : (
        <Table
          caption={title}
          minWidth="560px"
          head={[
            { label: 'What' },
            { label: props.who },
            { label: 'Rows', align: 'right' },
            { label: 'Columns', align: 'right' },
            { label: 'Size', align: 'right' },
          ]}
        >
          {ports.map((port) => (
            <tr key={port.name}>
              <Cell isHead>
                <Code>{port.name}</Code>
                <span style={{ display: 'block', fontWeight: 400, color: INK.soft }}>
                  {port.is_there ? KINDS[port.kind] : 'Not saved'}
                  {port.model_version !== null && `, version ${port.model_version}`}
                </span>
              </Cell>
              <Cell>{props.whoOf(port)}</Cell>
              <Cell align="right">{port.rows !== null && formatCount(port.rows)}</Cell>
              <Cell align="right">{port.columns.length > 0 && port.columns.length}</Cell>
              <Cell align="right" isLast>
                {port.bytes !== null && sizeOf(port.bytes)}
              </Cell>
            </tr>
          ))}
        </Table>
      )}
      {ports
        .filter((port) => port.columns.length > 0)
        .map((port) => (
          <Columns key={port.name} port={port} />
        ))}
      {renderRows && ports.filter((port) => port.kind === 'table' && port.is_there).map(renderRows)}
    </section>
  );
}

/** The columns of a table, first those with missing values. */
function Columns({ port }: { port: Port }) {
  const columns = [...port.columns].sort((a, b) => b.missing - a.missing);
  const holes = columns.filter((column) => column.missing > 0).length;
  return (
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        Columns of {port.name}: {columns.length}
        {holes ? `, ${holes} with missing values` : ', none with missing values'}
      </summary>
      <Table
        caption={`Columns of ${port.name}`}
        head={[{ label: 'Column' }, { label: 'Type' }, { label: 'Missing', align: 'right' }]}
      >
        {columns.map((column) => (
          <tr key={column.name}>
            <Cell isHead>
              <Code>{column.name}</Code>
            </Cell>
            <Cell>{column.type}</Cell>
            <Cell align="right" isLast>
              {missingText(column.missing)}
            </Cell>
          </tr>
        ))}
      </Table>
    </details>
  );
}

function missingText(share: number): string {
  if (share === 0) return 'None';
  return share < 0.001 ? 'Under 0.1%' : `${Number((share * 100).toFixed(1))}%`;
}

/** The records themselves, asked for only when somebody wants them. */
function FirstRows(props: { detail: PipelineDetail; run: number; block: string; output: string }) {
  const { detail, run, block, output } = props;
  const [isOpen, setIsOpen] = useState(false);
  const table = useBlockTable(detail.project, detail.key, run, block, isOpen ? output : undefined);
  return (
    <div style={{ marginTop: 6 }}>
      <span style={{ marginLeft: -8 }}>
        <TextButton onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? `Hide the rows of ${output}` : `See the first rows of ${output}`}
        </TextButton>
      </span>
      {isOpen && (
        <Loaded query={table}>
          {({ columns, rows, total }) => (
            <>
              <Table
                caption={`First rows of ${output}`}
                head={columns.map((column) => ({ label: column }))}
              >
                {rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((value, c) => (
                      <Cell key={c} isFirst={c === 0} isLast={c === row.length - 1}>
                        <span style={{ whiteSpace: 'nowrap' }}>
                          {value ?? <i style={{ color: INK.faint }}>missing</i>}
                        </span>
                      </Cell>
                    ))}
                  </tr>
                ))}
              </Table>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: INK.soft }}>
                {formatCount(rows.length)} of {formatCount(total)} rows.
              </p>
            </>
          )}
        </Loaded>
      )}
    </div>
  );
}
