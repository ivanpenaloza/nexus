import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { clock } from '../../pipelines/time';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { lastOf } from './names';

import type { Keeper, OpenFile } from './keeper';

/** What to do when a file could not be saved, or when someone else changed it too. */
export function SavingNotice({ file, keeper }: { file: OpenFile; keeper: Keeper }) {
  const [css] = useStyletron();
  if (file.state !== 'conflict' && file.state !== 'failed') return null;
  const isConflict = file.state === 'conflict';
  return (
    <div
      role="alert"
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '8px',
        padding: '6px 16px',
        backgroundColor: '#FCE8EE',
        color: '#8A0031',
      })}
    >
      {isConflict
        ? 'Someone else changed this file too. Your text is still here. Which one stays?'
        : `Not saved. ${file.problem ?? ''} Your text is still here.`}
      {isConflict ? (
        <>
          <Button size="compact" onClick={() => void keeper.choose(file.path, 'mine')}>
            Keep mine
          </Button>
          <Button
            size="compact"
            kind="secondary"
            onClick={() => void keeper.choose(file.path, 'theirs')}
          >
            Use the other one
          </Button>
        </>
      ) : (
        <Button size="compact" onClick={() => void keeper.flush()}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function StatusBar(props: {
  files: OpenFile[];
  keeper: Keeper;
  canEdit: boolean;
  libraries: string[];
  onOpen: (path: string) => void;
}) {
  const [css] = useStyletron();
  const { files, keeper } = props;
  const savedAt = keeper.lastSaved();
  const wrong = files.find((f) => f.state === 'conflict' || f.state === 'failed');
  const isGoing = files.some((f) => f.state === 'waiting' || f.state === 'saving');
  return (
    <div
      className={css({
        display: 'flex',
        flex: 'none',
        flexWrap: 'wrap',
        gap: '4px 20px',
        padding: '6px 16px',
        fontSize: '13px',
        color: '#3D5C65',
        backgroundColor: NEXUS_PALETTE.teal100,
      })}
    >
      <span role="status">
        {!props.canEdit
          ? 'You can look, and not change'
          : wrong
            ? 'Not saved'
            : isGoing
              ? 'Saving'
              : savedAt
                ? `Saved at ${clock(savedAt)}`
                : 'Saved'}
      </span>
      {wrong && (
        <button
          type="button"
          onClick={() => props.onOpen(wrong.path)}
          className={css({
            padding: 0,
            border: 0,
            font: 'inherit',
            fontWeight: 700,
            color: '#8A0031',
            backgroundColor: 'transparent',
            textDecoration: 'underline',
            cursor: 'pointer',
          })}
        >
          Look at {lastOf(wrong.path)}
        </button>
      )}
      <span className={css({ marginLeft: 'auto' })}>{props.libraries.join(' · ')}</span>
    </div>
  );
}
