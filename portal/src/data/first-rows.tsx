import { useState } from 'react';
import { Button } from 'baseui/button';
import { Modal, ModalBody, ModalHeader } from 'baseui/modal';

import { DataTable } from '../components/data-table';
import { Loaded } from '../components/layout';
import { Segments } from '../pipelines/parts';
import { Help } from './fields';
import { useRecords } from './hooks';
import { counted, SPLIT_NAMES, SPLITS } from './words';

import type { RecordsWanted } from './hooks';
import type { Split } from './types';

type Props = {
  project: string;
  table: string;
  number: number;
  layer: RecordsWanted['layer'];
};

/** A button that opens the first rows of a version. Leave it out for viewers. */
export function SeeRows(props: Props & { children: string; label?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        size="compact"
        kind="secondary"
        aria-label={props.label}
        onClick={() => setIsOpen(true)}
      >
        {props.children}
      </Button>
      {isOpen && <Rows {...props} onClose={() => setIsOpen(false)} />}
    </>
  );
}

const ABOUT: Record<Props['layer'], string> = {
  quarantine:
    'Who each customer is stays hidden. The number of the row is enough to find it in the file.',
  silver: 'The customers are codes. Nobody can turn them back into real numbers here.',
  gold: 'The customers are codes. Nobody can turn them back into real numbers here.',
  training: 'The customers are codes. Nobody can turn them back into real numbers here.',
};

/** Names of the columns that Nexus adds to the rows of quarantine. */
const ADDED: Record<string, string> = { _row: 'Row', _reasons: 'Why' };

function Rows({ project, table, number, layer, onClose }: Props & { onClose: () => void }) {
  const [split, setSplit] = useState<Split>('train');
  const isTraining = layer === 'training';
  const records = useRecords(project, table, {
    number,
    layer,
    split: isTraining ? split : undefined,
  });
  const what = layer === 'quarantine' ? 'Bad rows' : 'First rows';
  return (
    <Modal
      isOpen
      autoFocus
      onClose={onClose}
      overrides={{ Dialog: { style: { width: 'min(1120px, 94vw)' } } }}
    >
      <ModalHeader>
        {what} of version {number}
      </ModalHeader>
      <ModalBody>
        <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
          {isTraining && (
            <div>
              <Segments
                label="Part"
                options={SPLIT_NAMES.map((id) => ({ id, label: SPLITS[id].name }))}
                value={split}
                onChange={setSplit}
              />
            </div>
          )}
          <Loaded query={records}>
            {({ columns, rows, total }) => (
              <>
                <Help>
                  {rows.length} of {counted(total, 'row')}
                  {isTraining && ` for ${SPLITS[split].name.toLowerCase()}`}. {ABOUT[layer]}
                </Help>
                <DataTable
                  caption={what}
                  maxHeight="60vh"
                  rows={rows.map((cells, id) => ({ id, cells }))}
                  rowKey={(row) => row.id}
                  columns={columns.map((name, i) => ({
                    header: ADDED[name] ?? name,
                    align: rows.some(({ [i]: value }) => typeof value === 'number')
                      ? ('right' as const)
                      : undefined,
                    cell: (row: { cells: (typeof rows)[number] }) => valueWords(row.cells[i]),
                  }))}
                />
              </>
            )}
          </Loaded>
        </div>
      </ModalBody>
    </Modal>
  );
}

function valueWords(value: string | number | boolean | null): string {
  if (value === null) return 'Missing';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}
