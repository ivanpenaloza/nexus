import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { ApiError } from '../../api/client';
import { Loaded, Problem } from '../../components/layout';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { useMove, useNewFolder, useRemove, useWorkspace } from '../hooks';
import { CodeView } from './code-view';
import { FileTabs } from './file-tabs';
import { FileTree } from './file-tree';
import { STACKED } from './full-page';
import { isInside, lastOf, movedPath } from './names';
import { Notice } from './notice';
import { SavingNotice, StatusBar } from './saving';
import { useAction } from './use-action';
import { useFiles } from './use-files';
import { Workbench } from './workbench';

import type { Workspace } from '../types';
import type { Undo } from './workbench';

type Props = {
  project: string;
  model: string;
  canEdit: boolean;
  undo: Undo | null;
  setUndo: (undo: Undo | null) => void;
  firstFile: string | null;
  /** Why this editor is here and not VS Code: it does not answer, or the person chose this one.
   * Null for viewers, and where there is no VS Code. */
  instead: 'off' | 'chosen' | null;
  onVsCode: () => void;
};

/**
 * The files without VS Code: to read them, and to write when this Nexus has no VS Code or it does
 * not answer. It goes away when every place where Nexus runs has VS Code.
 */
export function SimpleEditor(props: Props) {
  const workspace = useWorkspace(props.project, props.model);
  return <Loaded query={workspace}>{(found) => <Inside {...props} workspace={found} />}</Loaded>;
}

function Inside(props: Props & { workspace: Workspace }) {
  const [css] = useStyletron();
  const { project, model, canEdit, undo, setUndo, workspace } = props;
  const { keeper, files, create } = useFiles(project, model, workspace);

  // What is open --------------------------------------------------------------------

  const paths = files.map((file) => file.path);
  const [tabs, setTabs] = useState<string[]>(() => {
    const path = props.firstFile ?? workspace.train_file ?? workspace.files[0]?.path;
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

  const folder = useNewFolder(project, model);
  const move = useMove(project, model);
  const remove = useRemove(project, model);

  /** What a change of the files would lose is saved before. */
  const save = async () => {
    if (await keeper.flush()) return;
    throw new ApiError(0, 'unsaved', 'Some text is not saved yet. Look at it before this.');
  };

  // VS Code would show the files without what is not saved here.
  const toVsCode = useAction(async () => {
    await save();
    props.onVsCode();
  });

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

  return (
    <Workbench
      {...{ project, model, canEdit, undo, setUndo, save }}
      state={workspace}
      onKind={(changed) => changed.train_file && openFile(changed.train_file)}
    >
      {!canEdit && (
        <Notice>
          You can read these files. Only editors and owners of the project change them.
        </Notice>
      )}
      {props.instead && (
        <Notice
          action={
            <Button isLoading={toVsCode.isGoing} onClick={() => toVsCode.run()}>
              {props.instead === 'off' ? 'Try again' : 'Open VS Code'}
            </Button>
          }
        >
          {props.instead === 'off' && 'VS Code does not answer. '}
          This is the simple editor of Nexus, with the same files.
        </Notice>
      )}
      {toVsCode.error ? <Problem error={toVsCode.error} /> : null}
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
            backgroundColor: NEXUS_PALETTE.white,
            [STACKED]: { height: '80vh' },
          })}
        >
          <FileTabs open={open} at={file?.path} onOpen={openFile} onClose={closeFile} />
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
          <StatusBar {...{ files, keeper, canEdit }} onOpen={openFile} />
        </section>
      </div>
    </Workbench>
  );
}
