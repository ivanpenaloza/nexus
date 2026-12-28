import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ApiError } from '../../api/client';
import { useModel, useProject } from '../../api/hooks';
import { Loaded, Loading, Problem } from '../../components/layout';
import { useProjectKey } from '../../pages/use-project-key';
import { Trail } from '../../shell/trail';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import {
  isMoving,
  useMove,
  useNewFolder,
  useRemove,
  useRestore,
  useSetKind,
  useTrain,
  useTraining,
  useTrainings,
  useWorkspace,
} from '../hooks';
import { modelPath, vscodePath } from '../paths';
import { ProcessSteps } from '../process-steps';
import { useChosen } from '../trainings/chosen';
import { KindChoice, Pill, TrainButton } from '../trainings/controls';
import { NoFiles } from '../trainings/no-files';
import { CodeView } from './code-view';
import { ComparePanel } from './compare-panel';
import { FileTabs } from './file-tabs';
import { FileTree } from './file-tree';
import { FullPage, STACKED } from './full-page';
import { isInside, lastOf, movedPath } from './names';
import { SavingNotice, StatusBar } from './saving';
import { Terminal } from './terminal';
import { TrainPanel } from './train-panel';
import { useFiles } from './use-files';
import { VersionPanel } from './version-panel';

import type { ReactNode } from 'react';
import type { ModelKind, Workspace } from '../types';

const PANELS = [
  { id: 'train', name: 'Train' },
  { id: 'compare', name: 'Compare' },
  { id: 'version', name: 'Version' },
] as const;
type Panel = (typeof PANELS)[number]['id'];

type Undo = { said: string; code: string };

export function EditorPage() {
  const project = useProjectKey();
  const { model = '' } = useParams();
  // Another model is another editor: nothing that was open here belongs there.
  return <Editor key={`${project}/${model}`} project={project} model={model} />;
}

function Editor({ project, model }: { project: string; model: string }) {
  const workspace = useWorkspace(project, model);
  const role = useProject(project).data?.role ?? 'viewer';
  const canEdit = role !== 'viewer';
  return (
    <FullPage>
      {/* The steps have the margins of the other pages, which are not here. */}
      <div style={{ flex: 'none', padding: '24px 24px 0', marginBottom: -20 }}>
        <ProcessSteps project={project} model={model} here="training" />
      </div>
      <Loaded query={workspace}>
        {(found) =>
          found.exists ? (
            <Bench {...{ project, model, canEdit }} workspace={found} />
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
    </FullPage>
  );
}

/** The way back, the name of the model, and what can be done with it. */
function Head(props: { project: string; model: string; children?: ReactNode }) {
  const [css, theme] = useStyletron();
  const { project, model } = props;
  const projectName = useProject(project).data?.name ?? project;
  const modelName = useModel(project, model).data?.name ?? model;
  return (
    <div
      className={css({
        display: 'flex',
        flex: 'none',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px 16px',
        padding: '12px 24px',
        borderBottom: `1px solid ${NEXUS_PALETTE.teal100}`,
        backgroundColor: NEXUS_PALETTE.white,
      })}
    >
      <div>
        <div style={{ marginBottom: -14 }}>
          <Trail
            steps={[
              { label: 'Projects', to: '/' },
              { label: projectName, to: `/p/${project}` },
              { label: modelName, to: modelPath(project, model) },
              { label: 'Editor' },
            ]}
          />
        </div>
        <h1 className={css({ ...theme.typography.HeadingSmall, margin: 0 })}>{modelName}</h1>
      </div>
      {props.children}
    </div>
  );
}

function Bench(props: { project: string; model: string; canEdit: boolean; workspace: Workspace }) {
  const [css] = useStyletron();
  const { project, model, canEdit, workspace } = props;
  const [address, setAddress] = useSearchParams();
  const navigate = useNavigate();
  const codeOf = (useLocation().state as { codeOf?: string } | null)?.codeOf;
  const { keeper, files, create } = useFiles(project, model, workspace);

  // What is open --------------------------------------------------------------------

  const paths = files.map((file) => file.path);
  const first = (known: Workspace) => known.train_file ?? known.files[0]?.path;
  const [tabs, setTabs] = useState<string[]>(() => {
    const path = codeOf ? 'nexus.yaml' : first(workspace);
    return path ? [path] : [];
  });
  const [shown, setShown] = useState(tabs[0]);
  const [at, setAt] = useState(tabs[0] ?? '');
  const open = tabs.filter((path) => paths.includes(path));
  const file = files.find((one) => one.path === shown) ?? files.find((f) => f.path === open[0]);

  const openFile = (path: string) => {
    setTabs((now) => (now.includes(path) ? now : [...now, path]));
    setShown(path);
    setAt(path);
  };
  const closeFile = (path: string) => {
    const left = open.filter((one) => one !== path);
    setTabs(left);
    if (file?.path === path) setShown(left.at(-1) ?? '');
  };

  // Changes of the files ------------------------------------------------------------

  const [undo, setUndo] = useState<Undo | null>(() =>
    codeOf && workspace.undo
      ? { said: `These are the files of ${codeOf}`, code: workspace.undo }
      : null
  );
  const folder = useNewFolder(project, model);
  const move = useMove(project, model);
  const remove = useRemove(project, model);
  const restore = useRestore(project, model);
  const setKind = useSetKind(project, model);

  /** What a change of the files would lose is saved before. */
  const save = async () => {
    if (await keeper.flush()) return;
    throw new ApiError(0, 'unsaved', 'Some text is not saved yet. Look at it before this.');
  };

  const actions = {
    createFile: async (path: string) => {
      await create(path);
      openFile(path);
    },
    createFolder: async (path: string) => {
      await folder.mutateAsync({ path });
      setAt(path);
    },
    move: async (path: string, to: string) => {
      await save();
      await move.mutateAsync({ path, to });
      setTabs((now) => now.map((one) => movedPath(one, path, to)));
      setShown((now) => now && movedPath(now, path, to));
      setAt(to);
    },
    remove: async (path: string) => {
      if (paths.every((one) => isInside(one, path))) {
        throw new ApiError(422, 'last-file', 'A model needs one file or more.');
      }
      await save();
      const left = await remove.mutateAsync({ path });
      setAt('');
      setUndo(left.undo ? { said: `${lastOf(path)} was deleted`, code: left.undo } : null);
    },
  };

  const bringBack = useAction(async () => {
    if (!undo) return;
    await save();
    await restore.mutateAsync({ code: undo.code });
    setUndo(null);
  });
  const chooseKind = useAction(async (kind: ModelKind) => {
    await save();
    const changed = await setKind.mutateAsync({ kind });
    if (changed.train_file) openFile(changed.train_file);
  });

  // Trainings -----------------------------------------------------------------------

  const list = useTrainings(project, model);
  const all = list.data?.trainings ?? [];
  const ours = all.filter((training) => training.source === 'editor');
  const chosen = useChosen(all);
  const key = address.get('training') ?? ours[0]?.key;
  const training = useTraining(project, model, key);
  const asked = address.get('panel');
  const panel: Panel = PANELS.find((one) => one.id === asked)?.id ?? 'train';
  const train = useTrain(project, model);

  const show = (next: { training?: string; panel?: Panel }) =>
    setAddress(
      (now) => {
        if (next.training) now.set('training', next.training);
        if (next.panel) now.set('panel', next.panel);
        return now;
      },
      { replace: true }
    );
  const start = useAction(async () => {
    await save();
    const started = await train.mutateAsync();
    show({ training: started.key, panel: 'train' });
  });
  const leave = useAction(async () => {
    await save();
    navigate(vscodePath(project, model));
  });
  const isBusy =
    start.isGoing || ours.some(isMoving) || (training.data ? isMoving(training.data) : false);

  const problem = start.error ?? leave.error ?? chooseKind.error ?? bringBack.error;

  return (
    <>
      <Head project={project} model={model}>
        {canEdit && (
          <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
            <KindChoice
              kind={workspace.kind}
              isDisabled={isBusy || chooseKind.isGoing}
              onChoose={(kind) => chooseKind.run(kind)}
            />
            {workspace.has_vscode && (
              <Button
                kind="secondary"
                isLoading={leave.isGoing}
                onClick={() => leave.run()}
                startEnhancer={() => <img src="/file-icons/folder-vscode.svg" alt="" width={18} />}
              >
                Open in VS Code
              </Button>
            )}
            <TrainButton
              hasTrained={ours.length > 0}
              isStarting={start.isGoing}
              isDisabled={isBusy || chooseKind.isGoing || workspace.why_not !== null}
              onPress={() => start.run()}
            />
          </div>
        )}
      </Head>
      {problem ? (
        <div className={css({ flex: 'none', padding: '0 24px' })}>
          <Problem error={problem} />
        </div>
      ) : null}
      <div
        className={css({
          display: 'grid',
          flex: '1 1 auto',
          gridTemplateColumns: '228px minmax(0, 1fr) minmax(380px, 33%)',
          gridTemplateRows: 'minmax(480px, 1fr)',
          minHeight: 0,
          [STACKED]: { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'none' },
        })}
      >
        <FileTree
          name={model}
          files={paths}
          folders={workspace.folders}
          unsaved={new Set(files.filter((f) => f.state !== 'saved').map((f) => f.path))}
          at={at}
          isReadOnly={!canEdit}
          onPick={(path, isFolder) => (isFolder ? setAt(path) : openFile(path))}
          actions={actions}
        />
        <section
          aria-label="Code"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            minHeight: 0,
            [STACKED]: { height: '80vh' },
          })}
        >
          <FileTabs open={open} at={file?.path} onOpen={openFile} onClose={closeFile} />
          {undo && (
            <div
              role="status"
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '4px 16px',
                backgroundColor: '#FDF3DC',
              })}
            >
              {undo.said}.
              <Button
                size="compact"
                kind="tertiary"
                isLoading={bringBack.isGoing}
                onClick={() => bringBack.run()}
              >
                Undo
              </Button>
              <Button size="compact" kind="tertiary" onClick={() => setUndo(null)}>
                Hide
              </Button>
            </div>
          )}
          {file && <SavingNotice file={file} keeper={keeper} />}
          <div className={css({ flex: '1 1 auto', minHeight: 0 })}>
            {file ? (
              <CodeView
                path={file.path}
                text={file.text}
                isReadOnly={!canEdit}
                onWrite={(path, text) => keeper.write(path, text)}
                onSave={() => void keeper.flush()}
              />
            ) : (
              <p className={css({ padding: '24px', margin: 0, color: '#56707A' })}>
                Press a file to open it.
              </p>
            )}
          </div>
          <Terminal
            lines={training.data?.log ?? []}
            empty={
              !canEdit
                ? 'Only editors and owners see what the code writes.'
                : key
                  ? 'Nothing yet.'
                  : 'Press Train, and what the code says appears here.'
            }
          />
          <StatusBar
            {...{ files, keeper, canEdit }}
            libraries={workspace.libraries}
            onOpen={openFile}
          />
        </section>
        <aside
          aria-label="Trainings"
          className={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            // Cards that hide what overflows would shrink to the height of the window.
            gridAutoRows: 'max-content',
            alignContent: 'start',
            gap: '14px',
            minHeight: 0,
            overflow: 'auto',
            // Room at the end for the symbol of the assistant.
            padding: '16px 20px 96px',
            borderLeft: `1px solid ${NEXUS_PALETTE.teal100}`,
          })}
        >
          <div role="group" aria-label="Panel" className={css({ display: 'flex', gap: '6px' })}>
            {PANELS.map(({ id, name }) => (
              <Pill key={id} isOn={panel === id} onPress={() => show({ panel: id })}>
                {name}
              </Pill>
            ))}
          </div>
          {canEdit && workspace.why_not && (
            <p role="status" className={css({ margin: 0, color: '#6B4700' })}>
              It cannot train now. {workspace.why_not}
            </p>
          )}
          {panel === 'compare' ? (
            <Loaded query={list}>
              {(found) => <ComparePanel {...{ project, model, found, chosen }} />}
            </Loaded>
          ) : key && training.isPending ? (
            <Loading />
          ) : key && !training.data ? (
            <Problem error={training.error} />
          ) : panel === 'version' ? (
            <VersionPanel
              {...{ project, model, all, canEdit }}
              training={training.data}
              onPick={(next) => show({ training: next })}
            />
          ) : training.data ? (
            <TrainPanel
              {...{ project, model, canEdit }}
              training={training.data}
              onCompare={() => show({ panel: 'compare' })}
              onMakeVersion={() => show({ panel: 'version' })}
            />
          ) : (
            <p className={css({ margin: 0, color: '#3D5C65' })}>
              No training yet. Press Train to see how the model of these files learns.
            </p>
          )}
        </aside>
      </div>
    </>
  );
}

/** Something that takes several steps: whether it is going, and what went wrong. */
function useAction<In extends unknown[]>(work: (...given: In) => Promise<void>) {
  const [isGoing, setIsGoing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = (...given: In) => {
    setIsGoing(true);
    setError(null);
    void work(...given)
      .catch(setError)
      .finally(() => setIsGoing(false));
  };
  return { isGoing, error, run };
}
