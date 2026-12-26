import { useState } from 'react';
import { useStyletron } from 'baseui';

import { INK, LINE } from '../parts';
import { PanelTable } from './table';
import { Lead, PADDING, Picker, SmallTitle } from './ui';
import { counted, modeWords, whenWords } from './words';

import type { PipelineDetail, PipelineVersion } from '../types';

type Difference = { where: string; before: string; after: string };

/** What two versions have different. The blocks are told by `changes`, a sentence for each. */
export function differencesOf(before: PipelineVersion, after: PipelineVersion): Difference[] {
  const facts = (version: PipelineVersion) => ({
    'What it is for': modeWords(version) || 'By hand',
    'Schedule: runs': version.schedule_text,
    'Schedule: finish by': version.finish_by ?? 'No limit',
  });
  const [old, now] = [facts(before), facts(after)];
  return (Object.keys(old) as (keyof typeof old)[])
    .filter((where) => old[where] !== now[where])
    .map((where) => ({ where, before: old[where], after: now[where] }));
}

/** Every version of the pipeline, and what makes two of them different. */
export function Versions({ pipeline }: { pipeline: PipelineDetail }) {
  const [css] = useStyletron();
  const versions = [...pipeline.versions].sort((a, b) => b.number - a.number);
  return (
    <>
      {versions.length > 1 && <Comparison pipeline={pipeline} versions={versions} />}
      <SmallTitle>Published</SmallTitle>
      {versions.map((version) => (
        <div
          key={version.number}
          className={css({
            borderTop: `1px solid ${LINE}`,
            padding: `12px ${PADDING}px`,
            fontSize: '14px',
            lineHeight: '21px',
            color: INK.soft,
          })}
        >
          <strong className={css({ color: INK.strong })}>
            Version {version.number}
            {version.number === pipeline.version && ', in use'}
          </strong>
          <br />
          {version.schedule_text}. {counted(version.runs, 'run')}. Published by {version.created_by}{' '}
          {whenWords(version.created_at, pipeline.timezone)}.
          {version.changes.length > 0 && (
            <ul className={css({ margin: '6px 0 0', paddingLeft: '18px', color: INK.strong })}>
              {version.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          )}
          {version.notes && <p className={css({ margin: '6px 0 0' })}>{version.notes}</p>}
        </div>
      ))}
    </>
  );
}

function Comparison(props: { pipeline: PipelineDetail; versions: PipelineVersion[] }) {
  const [css] = useStyletron();
  const { versions, pipeline } = props;
  const [from, setFrom] = useState(versions[1].number);
  const [to, setTo] = useState(versions[0].number);
  const options = versions.map(({ number }) => ({
    id: String(number),
    label: `Version ${number}${number === pipeline.version ? ', in use' : ''}`,
  }));
  const before = versions.find((version) => version.number === from) ?? versions[1];
  const after = versions.find((version) => version.number === to) ?? versions[0];
  const differences = differencesOf(before, after);
  const text =
    before === after
      ? 'Both sides are the same version. Choose another one to compare.'
      : differences.length
        ? `${counted(differences.length, 'difference')} in what it is for and when it runs.`
        : 'Both run at the same time and for the same purpose. What else changed is under each version.';
  return (
    <>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '10px',
          padding: `14px ${PADDING}px 0`,
        })}
      >
        <Picker
          isLabelled
          label="Compare from"
          value={String(before.number)}
          options={options}
          onChange={(value) => setFrom(Number(value))}
        />
        <Picker
          isLabelled
          label="Compare to"
          value={String(after.number)}
          options={options}
          onChange={(value) => setTo(Number(value))}
        />
      </div>
      <Lead>{text}</Lead>
      {differences.length > 0 && (
        <PanelTable
          caption={`Version ${before.number} against version ${after.number}`}
          rows={differences}
          rowKey={(row) => row.where}
          columns={[
            { label: 'Where', width: 36, cell: (row) => row.where },
            { label: 'Before', width: 32, cell: (row) => row.before },
            { label: 'After', width: 32, cell: (row) => row.after },
          ]}
        />
      )}
    </>
  );
}
