import { useState } from 'react';
import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Icon } from '../trainings/icons';
import { FileIcon } from './file-icon';
import { lastOf, treeRows } from './names';

/** The folders and files of a model, to choose which one to read. */
export function FileList(props: {
  name: string;
  files: string[];
  folders: string[];
  at: string | undefined;
  onOpen: (path: string) => void;
}) {
  const [css, theme] = useStyletron();
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const fold = (path: string) =>
    setShut((now) => {
      const next = new Set(now);
      if (!next.delete(path)) next.add(path);
      return next;
    });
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
      {treeRows(props.files, props.folders, shut).map(({ path, depth, isFolder, isShut }) => {
        const isOn = path === props.at;
        return (
          <button
            key={path}
            type="button"
            aria-pressed={isFolder ? undefined : isOn}
            aria-expanded={isFolder ? !isShut : undefined}
            title={path}
            onClick={() => (isFolder ? fold(path) : props.onOpen(path))}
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
          </button>
        );
      })}
    </nav>
  );
}
