import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { useProject } from '../../api/hooks';
import { Loaded } from '../../components/layout';
import { useProjectKey } from '../../pages/use-project-key';
import { useFilesState } from '../hooks';
import { ProcessSteps } from '../process-steps';
import { NoFiles } from '../trainings/no-files';
import { FullPage } from './full-page';
import { ReadFiles } from './read-files';
import { VsCodeFrame } from './vscode-frame';
import { Head, Workbench } from './workbench';

import type { FilesState } from '../types';
import type { Undo } from './workbench';

export function EditorPage() {
  const project = useProjectKey();
  const { model = '' } = useParams();
  // Another model is another editor: nothing that was open here belongs there.
  return <Editor key={`${project}/${model}`} project={project} model={model} />;
}

function Editor({ project, model }: { project: string; model: string }) {
  const state = useFilesState(project, model);
  const about = useProject(project);
  return (
    <FullPage>
      {/* The steps have the margins of the other pages, which are not here. */}
      <div style={{ flex: 'none', padding: '24px 24px 0', marginBottom: -20 }}>
        <ProcessSteps project={project} model={model} here="training" />
      </div>
      <Loaded query={about}>
        {({ role }) => {
          const canEdit = role !== 'viewer';
          return (
            <Loaded query={state}>
              {(found) =>
                found.exists ? (
                  <Files {...{ project, model, canEdit }} state={found} />
                ) : (
                  <>
                    <Head {...{ project, model }} />
                    <div style={{ padding: 24 }}>
                      <NoFiles {...{ project, model, canEdit }} />
                    </div>
                  </>
                )
              }
            </Loaded>
          );
        }}
      </Loaded>
    </FullPage>
  );
}

/** VS Code, for whoever can write. Viewers read the files without it. */
function Files(props: { project: string; model: string; canEdit: boolean; state: FilesState }) {
  const { project, model, canEdit, state } = props;
  const { pathname, search, state: given } = useLocation();
  const navigate = useNavigate();
  const [from] = useState(given as { codeOf?: string; undo?: string | null } | null);
  // It is said once: after reloading the page, that undo would take away what came later.
  useEffect(() => {
    if (given) void navigate(pathname + search, { replace: true, state: null });
  }, [given, navigate, pathname, search]);
  const [undo, setUndo] = useState<Undo | null>(
    from?.codeOf && from.undo
      ? { said: `These are the files of ${from.codeOf}`, code: from.undo }
      : null
  );
  return (
    <Workbench {...{ project, model, canEdit, state, undo, setUndo }}>
      {canEdit ? (
        <VsCodeFrame project={project} model={model} />
      ) : (
        <ReadFiles project={project} model={model} />
      )}
    </Workbench>
  );
}
