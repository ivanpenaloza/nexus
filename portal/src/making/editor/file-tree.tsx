import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Input } from 'baseui/input';

import { ApiError } from '../../api/client';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Icon } from '../trainings/icons';
import { FileIcon } from './file-icon';
import { allFolders, lastOf, parentOf, readName, treeRows } from './names';

import type { FormEvent } from 'react';
import type { IconName } from '../trainings/icons';
import type { Asking } from './names';

export type FileActions = {
  createFile: (path: string) => Promise<unknown>;
  createFolder: (path: string) => Promise<unknown>;
  move: (path: string, to: string) => Promise<unknown>;
  remove: (path: string) => Promise<unknown>;
};

/** The folders and files of a model. What is pressed is what the buttons above change. */
export function FileTree(props: {
  name: string;
  files: string[];
  folders: string[];
  /** The files with text that is not saved yet. */
  unsaved: ReadonlySet<string>;
  at: string;
  isReadOnly: boolean;
  onPick: (path: string, isFolder: boolean) => void;
  actions: FileActions;
}) {
  const [css, theme] = useStyletron();
  const { files, folders, at, isReadOnly, actions } = props;
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<Asking | null>(null);
  const [draft, setDraft] = useState('');
  const [wrong, setWrong] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const all = allFolders(files, folders);
  const folderHere = all.includes(at) ? at : parentOf(at);
  const hasOne = files.includes(at) || all.includes(at);

  const ask = (what: Asking) => {
    setAsking(what);
    setDraft(what === 'rename' ? at : '');
    setWrong('');
  };

  const run = async (action: () => Promise<unknown>) => {
    setIsSaving(true);
    setWrong('');
    try {
      await action();
      setAsking(null);
    } catch (error) {
      setWrong(error instanceof ApiError ? error.message : 'It did not work. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!asking || isSaving) return;
    const read = readName(asking, draft, at, files, folders);
    if ('wrong' in read) return setWrong(read.wrong);
    const { path } = read;
    // Whatever is new is seen: the folders above it open.
    setShut((now) => new Set([...now].filter((folder) => !path.startsWith(`${folder}/`))));
    if (asking === 'rename' && path === at) return setAsking(null);
    void run(() =>
      asking === 'file'
        ? actions.createFile(path)
        : asking === 'folder'
          ? actions.createFolder(path)
          : actions.move(at, path)
    );
  };

  const press = (path: string, isFolder: boolean) => {
    setAsking(null);
    setWrong('');
    if (isFolder) {
      setShut((now) => {
        const next = new Set(now);
        if (!next.delete(path)) next.add(path);
        return next;
      });
    }
    props.onPick(path, isFolder);
  };

  const tool = (icon: IconName, name: string, onPress: () => void, isDisabled = false) => (
    <button
      type="button"
      aria-label={name}
      title={name}
      disabled={isDisabled || isSaving}
      onClick={onPress}
      className={css({
        width: '44px',
        height: '44px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: 0,
        borderRadius: '12px',
        backgroundColor: 'transparent',
        color: isDisabled ? '#8A9BA1' : NEXUS_PALETTE.teal800,
        cursor: isDisabled ? 'default' : 'pointer',
        ':hover': isDisabled ? {} : { backgroundColor: NEXUS_PALETTE.teal100 },
        ':focus-visible': { outline: '3px solid #0B5CAD' },
      })}
    >
      <Icon name={icon} />
    </button>
  );

  const label = {
    file: `New file${folderHere ? ` in ${folderHere}` : ''}`,
    folder: `New folder${folderHere ? ` in ${folderHere}` : ''}`,
    rename: `New name or place of ${lastOf(at)}`,
  };

  return (
    <nav
      aria-label="Files of the model"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        minHeight: 0,
        overflow: 'auto',
        padding: '12px 8px',
        backgroundColor: '#F3F9FA',
        borderRight: `1px solid ${NEXUS_PALETTE.teal100}`,
      })}
    >
      <strong
        className={css({ ...theme.typography.LabelMedium, fontWeight: 700, padding: '0 8px' })}
      >
        {props.name}
      </strong>
      {!isReadOnly && (
        <div className={css({ display: 'flex' })}>
          {tool('new-file', 'New file', () => ask('file'))}
          {tool('new-folder', 'New folder', () => ask('folder'))}
          {tool('rename', 'Rename or move', () => ask('rename'), !hasOne)}
          {tool('remove', 'Delete', () => void run(() => actions.remove(at)), !hasOne)}
        </div>
      )}
      {asking && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className={css({ display: 'grid', gap: '8px', padding: '4px 8px 8px' })}
        >
          <label htmlFor="file-name" className={css({ ...theme.typography.LabelSmall })}>
            {label[asking]}
          </label>
          <Input
            id="file-name"
            size="compact"
            autoFocus
            value={draft}
            error={Boolean(wrong)}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              setWrong('');
            }}
            onKeyDown={(event) => event.key === 'Escape' && setAsking(null)}
          />
          <div className={css({ display: 'flex', gap: '4px' })}>
            <Button type="submit" size="compact" isLoading={isSaving}>
              {asking === 'rename' ? 'Rename' : 'Create'}
            </Button>
            <Button type="button" size="compact" kind="tertiary" onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {wrong && (
        <span role="alert" className={css({ padding: '0 8px 8px', color: '#8A0031' })}>
          {wrong}
        </span>
      )}
      {treeRows(files, folders, shut).map(({ path, depth, isFolder, isShut }) => {
        const isOn = path === at;
        return (
          <button
            key={path}
            type="button"
            aria-pressed={isOn}
            aria-expanded={isFolder ? !isShut : undefined}
            title={path}
            onClick={() => press(path, isFolder)}
            style={{ paddingLeft: 8 + depth * 16 }}
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              flex: 'none',
              minHeight: '36px',
              paddingRight: '8px',
              border: 0,
              borderRadius: '10px',
              fontFamily: 'inherit',
              fontSize: '14px',
              fontWeight: isFolder ? 600 : 500,
              textAlign: 'left',
              color: NEXUS_PALETTE.teal800,
              backgroundColor: isOn ? NEXUS_PALETTE.teal100 : 'transparent',
              cursor: 'pointer',
              ':hover': { backgroundColor: isOn ? NEXUS_PALETTE.teal100 : NEXUS_PALETTE.teal50 },
              ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '-3px' },
            })}
          >
            {isFolder ? (
              <Icon name={isShut ? 'shut' : 'open'} size={14} />
            ) : (
              <span aria-hidden className={css({ width: '14px', flex: 'none' })} />
            )}
            <FileIcon path={path} folder={isFolder ? (isShut ? 'shut' : 'open') : undefined} />
            <span
              className={css({
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              })}
            >
              {lastOf(path)}
            </span>
            {props.unsaved.has(path) && (
              <span className={css({ marginLeft: 'auto' })} title="Not saved yet">
                •
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
