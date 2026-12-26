import { useStyletron } from 'baseui';

import { DataTable } from '../components/data-table';
import { TestData, TrainingData } from './run-data';

import type { ReactNode } from 'react';
import type { Run } from './runs';

/** The header, three rows, and enough of the fourth to see that there are more. */
const THREE_ROWS = '264px';
const FOCUS_RING = { outline: '3px solid #0B5CAD', outlineOffset: '2px' };

/** What is being compared: the data each version learned from, the data that tested it, its report. */
export function VersionTable(props: {
  projectKey: string;
  runs: Run[];
  hidden: number[];
  onToggle: (id: number) => void;
  onHighlight: (id: number | undefined) => void;
  onOpen: (id: number) => void;
}) {
  const { projectKey, runs, hidden, onHighlight } = props;
  const isShown = (run: Run) => !hidden.includes(run.id);
  return (
    <DataTable
      caption="Versions being compared"
      columns={[
        {
          header: 'Version',
          cell: (run: Run) => (
            <RunToggle
              run={run}
              isShown={isShown(run)}
              // At least one stays, or there would be nothing to draw.
              isLast={isShown(run) && runs.length - hidden.length === 1}
              onToggle={() => props.onToggle(run.id)}
            />
          ),
        },
        {
          header: 'Training data',
          cell: (run) => (
            <OneLine>
              <TrainingData projectKey={projectKey} run={run} />
            </OneLine>
          ),
        },
        {
          header: 'Test data',
          cell: (run) => (
            <OneLine>
              <TestData run={run} />
            </OneLine>
          ),
        },
        {
          header: 'Report',
          screenOnly: true,
          cell: (run) => <OpenReport run={run} onOpen={() => props.onOpen(run.id)} />,
        },
      ]}
      rows={runs}
      rowKey={(run) => run.id}
      maxHeight={THREE_ROWS}
      onPoint={(run) => onHighlight(run && isShown(run) ? run.id : undefined)}
    />
  );
}

/** Every row has the same height, also on a phone, where the table scrolls sideways. */
function OneLine({ children }: { children: ReactNode }) {
  return <div style={{ whiteSpace: 'nowrap' }}>{children}</div>;
}

/** A run with its colour. Pressing it hides or shows it in every chart. */
function RunToggle(props: { run: Run; isShown: boolean; isLast: boolean; onToggle: () => void }) {
  const [css, theme] = useStyletron();
  const { run, isShown } = props;
  return (
    <button
      type="button"
      aria-pressed={isShown}
      title={isShown ? 'Hide in the charts' : 'Show in the charts'}
      disabled={props.isLast}
      onClick={props.onToggle}
      className={css({
        ...theme.typography.LabelSmall,
        display: 'flex',
        alignItems: 'center',
        gap: theme.sizing.scale300,
        minHeight: '40px',
        padding: `0 ${theme.sizing.scale500}`,
        borderWidth: 0,
        borderRadius: '999px',
        backgroundColor: theme.colors.backgroundSecondary,
        color: theme.colors.contentPrimary,
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        ':disabled': { cursor: 'default' },
        ':focus-visible': FOCUS_RING,
      })}
    >
      <ColorMark color={run.color} isFilled={isShown} />
      {run.label}
    </button>
  );
}

export function ColorMark({ color, isFilled = true }: { color: string; isFilled?: boolean }) {
  const [css] = useStyletron();
  return (
    <span
      aria-hidden="true"
      className={css({
        boxSizing: 'border-box',
        flex: 'none',
        width: '14px',
        height: '14px',
        borderRadius: '4px',
      })}
      style={{ border: `2px solid ${color}`, backgroundColor: isFilled ? color : 'transparent' }}
    />
  );
}

function OpenReport({ run, onOpen }: { run: Run; onOpen: () => void }) {
  const [css, theme] = useStyletron();
  return (
    <button
      type="button"
      aria-label={`Open report: ${run.label}`}
      onClick={onOpen}
      className={css({
        ...theme.typography.LabelSmall,
        minHeight: '40px',
        padding: 0,
        borderWidth: 0,
        backgroundColor: 'transparent',
        color: theme.colors.linkText,
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        ':hover': { color: theme.colors.linkHover },
        ':focus-visible': FOCUS_RING,
      })}
    >
      Open report
    </button>
  );
}
