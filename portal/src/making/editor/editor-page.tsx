import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Button } from 'baseui/button';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { useApi } from '../../api/api-context';
import { useProject } from '../../api/hooks';
import { Loaded, Loading } from '../../components/layout';
import { useProjectKey } from '../../pages/use-project-key';
import { useFilesState } from '../hooks';
import { ProcessSteps } from '../process-steps';
import { NoFiles } from '../trainings/no-files';
import { FullPage } from './full-page';
import { nameOf, unsavedIn } from './keeper';
import { Notice, PlainButton } from './notice';
import { VsCodeFrame } from './vscode-frame';
import { Head, Workbench } from './workbench';

import type { FilesState } from '../types';
import type { Undo } from './workbench';

// Only for viewers, and for editors when there is no VS Code.
const SimpleEditor = lazy(() =>
  import('./simple-editor').then((page) => ({ default: page.SimpleEditor }))
);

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

/** VS Code, for whoever can write. The simple editor is for reading, and when it does not open. */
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
  const [instead, setInstead] = useState<'off' | 'chosen' | null>(null);
  const shared = { project, model, canEdit, undo, setUndo };
  const turnOff = useCallback(() => setInstead('off'), []);
  const choose = () => setInstead('chosen');

  if (canEdit && state.has_vscode && !instead) {
    return (
      <Workbench
        {...shared}
        state={state}
        help={
          <>
            Does VS Code not open?{' '}
            <PlainButton onPress={choose}>Change to the simple editor</PlainButton>
          </>
        }
      >
        <LeftBehind project={project} model={model} onLook={choose} />
        <VsCodeFrame project={project} model={model} onOff={turnOff} onSimple={choose} />
      </Workbench>
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <SimpleEditor
        {...shared}
        firstFile={from?.codeOf ? 'nexus.yaml' : null}
        instead={canEdit ? instead : null}
        onVsCode={() => setInstead(null)}
      />
    </Suspense>
  );
}

/** Text of the simple editor that could not be saved. VS Code does not have it, so it is said. */
function LeftBehind(props: { project: string; model: string; onLook: () => void }) {
  const { email } = useApi();
  const look = () => unsavedIn(nameOf(email, props.project, props.model)).join(', ');
  const [files, setFiles] = useState(look);
  // It can still be on its way to Nexus, from the page of before.
  useEffect(() => {
    if (!files) return;
    const again = setInterval(() => setFiles(look()), 2000);
    return () => clearInterval(again);
  });
  if (!files) return null;
  return (
    <Notice
      isWarning
      action={
        <Button size="compact" kind="tertiary" onClick={props.onLook}>
          Look at it
        </Button>
      }
    >
      What you wrote before in the simple editor is not saved: {files}.
    </Notice>
  );
}
