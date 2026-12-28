import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Icon } from '../trainings/icons';
import { FileIcon } from './file-icon';
import { lastOf, parentOf } from './names';

/** The files that are open, as in every editor of code. */
export function FileTabs(props: {
  open: string[];
  at: string | undefined;
  onOpen: (path: string) => void;
  onClose: (path: string) => void;
}) {
  const [css] = useStyletron();
  /** Two files can have the same name in other folders. */
  const nameOf = (path: string) => {
    const isAlone = props.open.filter((one) => lastOf(one) === lastOf(path)).length === 1;
    return isAlone ? lastOf(path) : `${lastOf(path)} (${parentOf(path) || 'first level'})`;
  };
  return (
    <div
      role="group"
      aria-label="Open files"
      className={css({
        display: 'flex',
        flex: 'none',
        minHeight: '44px',
        overflowX: 'auto',
        backgroundColor: NEXUS_PALETTE.teal50,
      })}
    >
      {props.open.map((path) => {
        const isOn = path === props.at;
        const button = {
          border: '0',
          backgroundColor: 'transparent',
          color: NEXUS_PALETTE.teal800,
          cursor: 'pointer',
          ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '-3px' },
        };
        return (
          <div
            key={path}
            className={css({
              display: 'flex',
              flex: 'none',
              borderRight: `1px solid ${NEXUS_PALETTE.teal100}`,
              borderTop: `2px solid ${isOn ? NEXUS_PALETTE.teal600 : 'transparent'}`,
              backgroundColor: isOn ? NEXUS_PALETTE.white : 'transparent',
            })}
          >
            <button
              type="button"
              aria-pressed={isOn}
              title={path}
              onClick={() => props.onOpen(path)}
              className={css({
                ...button,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '0 4px 0 14px',
                fontFamily: 'inherit',
                fontSize: '14px',
                fontWeight: isOn ? 700 : 500,
                whiteSpace: 'nowrap',
              })}
            >
              <FileIcon path={path} size={16} />
              {nameOf(path)}
            </button>
            <button
              type="button"
              aria-label={`Close ${path}`}
              onClick={() => props.onClose(path)}
              className={css({ ...button, width: '36px', display: 'grid', placeItems: 'center' })}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
