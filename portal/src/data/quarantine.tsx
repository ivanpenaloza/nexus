import { useState } from 'react';
import { useStyletron } from 'baseui';

import { Panel, Section } from '../components/layout';
import { SERIES } from '../theme/chart-colors';
import { Bars } from './bits';
import { SelectField } from './fields';
import { SeeRows } from './first-rows';
import { counted, shareWords } from './words';

import type { TableDetail } from './types';

/** The rows that broke a rule: how many, and why. They stay beside the file, in bronze. */
export function QuarantineSection(props: {
  project: string;
  table: TableDetail;
  canEdit: boolean;
}) {
  const [css] = useStyletron();
  const { project, table, canEdit } = props;
  const looked = table.versions.filter((one) => one.layer === 'bronze' && one.detail.quarantine);
  const [chosen, setChosen] = useState<string | null>(null);
  const version = looked.find((one) => String(one.number) === chosen) ?? looked[0];
  const quarantine = version?.detail.quarantine;
  if (!quarantine) return null;
  const { rows, of, share, reasons, address } = quarantine;
  const most = table.rules?.most_bad;
  return (
    <Section
      title="Quarantine"
      lead="Rows that break a rule never get to silver. They are kept apart with the reason, so someone can correct them where they come from."
    >
      <Panel>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)',
            gap: '24px 40px',
            fontSize: '14px',
            lineHeight: '20px',
            '@media (max-width: 760px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
          })}
        >
          <div className={css({ display: 'grid', alignContent: 'start', gap: '14px' })}>
            {looked.length > 1 && (
              <SelectField
                label="File"
                options={looked.map((one) => ({
                  id: String(one.number),
                  label: `Version ${one.number}, ${counted(one.detail.quarantine!.rows, 'bad row')}`,
                }))}
                value={String(version.number)}
                onChange={setChosen}
              />
            )}
            <div>
              <strong className={css({ fontSize: '28px', lineHeight: '34px' })}>
                {shareWords(share)}
              </strong>
              <div>
                {counted(rows, 'bad row')} of {of.toLocaleString('en-US')}, version {version.number}
              </div>
              {most !== undefined && <div>The limit of this table is {most}%</div>}
            </div>
            {canEdit && address && (
              <div>
                <SeeRows
                  project={project}
                  table={table.key}
                  number={version.number}
                  layer="quarantine"
                >
                  See the bad rows
                </SeeRows>
              </div>
            )}
          </div>
          {reasons.length ? (
            <Bars
              label={`Why the rows of version ${version.number} are in quarantine`}
              color={SERIES[1]}
              bars={reasons.map((one) => ({
                name: one.reason,
                share: rows ? one.rows / rows : 0,
                value: counted(one.rows, 'row'),
              }))}
            />
          ) : (
            <p className={css({ margin: 0 })}>Every row of this file was good.</p>
          )}
        </div>
      </Panel>
    </Section>
  );
}
