import { useState } from 'react';
import { useStyletron } from 'baseui';

import { Loaded } from '../../components/layout';
import { MONO } from '../../pipelines/parts';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { useWorkspace } from '../hooks';
import { FileList } from './file-list';
import { STACKED } from './full-page';
import { Notice } from './notice';

import type { Workspace } from '../types';

/** The files for viewers, who read them and change nothing. Who writes has VS Code. */
export function ReadFiles({ project, model }: { project: string; model: string }) {
  const workspace = useWorkspace(project, model);
  return <Loaded query={workspace}>{(found) => <Files name={model} workspace={found} />}</Loaded>;
}

function Files({ name, workspace }: { name: string; workspace: Workspace }) {
  const [css] = useStyletron();
  const { files, folders, train_file } = workspace;
  const [chosen, setChosen] = useState(train_file);
  const file = files.find((one) => one.path === chosen) ?? files[0];
  const lines = file?.text.replace(/\n$/, '').split('\n') ?? [];
  return (
    <>
      <Notice>You can read these files. Only editors and owners of the project change them.</Notice>
      <div
        className={css({
          display: 'grid',
          flex: '1 1 auto',
          gridTemplateColumns: '228px minmax(0, 1fr)',
          gridTemplateRows: 'minmax(0, 1fr)',
          minHeight: 0,
          [STACKED]: { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'none' },
        })}
      >
        <FileList
          name={name}
          files={files.map((one) => one.path)}
          folders={folders}
          at={file?.path}
          onOpen={setChosen}
        />
        {file && (
          <section
            key={file.path}
            aria-label={`Text of ${file.path}`}
            // It has its own scroll bar, which the keyboard has to reach.
            tabIndex={0}
            className={css({
              display: 'flex',
              minWidth: 0,
              overflow: 'auto',
              padding: '12px 0',
              backgroundColor: NEXUS_PALETTE.white,
              fontFamily: MONO,
              fontSize: '14px',
              lineHeight: '22px',
              [STACKED]: { height: '80vh' },
              ':focus-visible': { outline: '2px solid #0B5CAD', outlineOffset: '-2px' },
            })}
          >
            <pre
              aria-hidden
              className={css({
                flex: 'none',
                margin: 0,
                padding: '0 12px 0 16px',
                font: 'inherit',
                textAlign: 'right',
                color: '#56707A',
                userSelect: 'none',
              })}
            >
              {lines.map((_, at) => at + 1).join('\n')}
            </pre>
            <pre className={css({ margin: 0, paddingRight: '16px', font: 'inherit' })}>
              {lines.join('\n')}
            </pre>
          </section>
        )}
      </div>
    </>
  );
}
