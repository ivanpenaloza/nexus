import { useEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { formatKpi } from '../../components/format';
import { Loaded, Loading, Problem } from '../../components/layout';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { useChosen } from '../trainings/chosen';
import { Icon } from '../trainings/icons';
import { stateOf } from '../trainings/words';
import { ComparePanel } from './compare-panel';
import { STACKED } from './full-page';
import { PanelCard } from './panel-parts';
import { Terminal } from './terminal';
import { TrainPanel } from './train-panel';
import { VersionPanel } from './version-panel';

import type { ReactNode, Ref } from 'react';
import type { FilesState, TrainingDetail, Trainings } from '../types';

export const PANELS = [
  { id: 'train', name: 'Train', icon: 'play' },
  { id: 'compare', name: 'Compare', icon: 'chart' },
  { id: 'version', name: 'Version', icon: 'tag' },
] as const;
export type Panel = (typeof PANELS)[number]['id'];

type Query<T> = { data: T | undefined; error: unknown; isPending: boolean };

type Props = {
  project: string;
  model: string;
  canEdit: boolean;
  state: FilesState;
  list: Query<Trainings>;
  /** The one that is shown, if there is any. */
  trainingKey: string | undefined;
  training: Query<TrainingDetail>;
  panel: Panel;
  show: (next: { training?: string; panel?: Panel }) => void;
  isFolded: boolean;
  onFold: (isFolded: boolean) => void;
  help?: ReactNode;
};

const FOCUS = { ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '-3px' } };

/** What the files of this model give: beside the code, or folded in a thin bar. */
export function Results(props: Props) {
  const [css, theme] = useStyletron();
  const { panel, show, isFolded, onFold } = props;
  const foldButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  // Training opens the results too, and then the keyboard stays in the code.
  const isPressed = useRef(false);
  const press = () => {
    isPressed.current = true;
  };
  useEffect(() => {
    // The button that was pressed is gone, so the keyboard goes on from the one in its place.
    if (isPressed.current) (isFolded ? openButton : foldButton).current?.focus();
    isPressed.current = false;
    // The charts do not see that there is room again.
    if (!isFolded) window.dispatchEvent(new Event('resize'));
  }, [isFolded]);
  return (
    <aside
      aria-label="Trainings"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        borderLeft: `1px solid ${NEXUS_PALETTE.teal100}`,
      })}
    >
      {isFolded && <Folded {...props} openButton={openButton} onPress={press} />}
      <div
        role="group"
        aria-label="Panel"
        className={css({
          display: isFolded ? 'none' : 'flex',
          flex: 'none',
          alignItems: 'stretch',
          padding: '0 8px 0 12px',
          backgroundColor: NEXUS_PALETTE.white,
          boxShadow: `inset 0 -1px 0 ${NEXUS_PALETTE.teal100}`,
        })}
      >
        {PANELS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={panel === id}
            onClick={() => show({ panel: id })}
            className={css({
              ...theme.typography.LabelMedium,
              minHeight: '48px',
              padding: '0 14px',
              border: 0,
              cursor: 'pointer',
              color: panel === id ? NEXUS_PALETTE.teal800 : '#3D5C65',
              backgroundColor: 'transparent',
              boxShadow: `inset 0 -3px 0 ${panel === id ? NEXUS_PALETTE.teal500 : 'transparent'}`,
              ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
              ...FOCUS,
            })}
          >
            {name}
          </button>
        ))}
        <button
          ref={foldButton}
          type="button"
          aria-label="Fold the results away"
          title="Fold the results away"
          onClick={() => {
            press();
            onFold(true);
          }}
          className={css({
            display: 'grid',
            placeItems: 'center',
            width: '44px',
            marginLeft: 'auto',
            border: 0,
            cursor: 'pointer',
            color: NEXUS_PALETTE.teal800,
            backgroundColor: 'transparent',
            ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
            ...FOCUS,
          })}
        >
          <Icon name="fold" />
        </button>
      </div>
      {/* Folded, it only hides: what was chosen and written stays. */}
      <div
        className={css({
          display: isFolded ? 'none' : 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          // Cards that hide what overflows would shrink to the height of the window.
          gridAutoRows: 'max-content',
          alignContent: 'start',
          gap: '14px',
          flex: '1 1 auto',
          minHeight: 0,
          overflow: 'auto',
          // Room at the end for the symbol of the assistant.
          padding: '14px 14px 96px',
        })}
      >
        <Inside {...props} />
      </div>
    </aside>
  );
}

function Inside(props: Props) {
  const [css] = useStyletron();
  const { project, model, canEdit, state, list, training, trainingKey, panel, show } = props;
  const all = list.data?.trainings ?? [];
  const chosen = useChosen(all);
  const said = (
    <PanelCard title="What the code said">
      <Terminal
        lines={training.data?.log ?? []}
        empty={canEdit ? 'Nothing yet.' : 'Only editors and owners see what the code writes.'}
      />
    </PanelCard>
  );
  return (
    <>
      {panel === 'compare' ? (
        <Loaded query={list}>
          {(found) => <ComparePanel {...{ project, model, found, chosen }} />}
        </Loaded>
      ) : trainingKey && training.isPending ? (
        <Loading />
      ) : trainingKey && !training.data ? (
        <Problem error={training.error} />
      ) : panel === 'version' ? (
        <VersionPanel
          {...{ project, model, all, canEdit }}
          training={training.data}
          onPick={(next) => show({ training: next })}
        />
      ) : training.data ? (
        <>
          <TrainPanel
            {...{ project, model, canEdit }}
            training={training.data}
            onCompare={() => show({ panel: 'compare' })}
            onMakeVersion={() => show({ panel: 'version' })}
          />
          {training.data.source === 'editor' && said}
        </>
      ) : (
        <p className={css({ margin: 0, color: '#3D5C65' })}>
          No training yet. {canEdit && 'Press Train to see how the model of these files learns.'}
        </p>
      )}
      {panel === 'train' && state.libraries.length > 0 && (
        <p className={css({ margin: 0, fontSize: '13px', lineHeight: '19px', color: '#56707A' })}>
          Libraries of a training: {state.libraries.join(' · ')}
        </p>
      )}
      {panel === 'train' && props.help && (
        <p className={css({ margin: 0, fontSize: '13px', lineHeight: '19px', color: '#56707A' })}>
          {props.help}
        </p>
      )}
    </>
  );
}

/** The thin bar: one press opens each panel, and the last result stays in sight. */
function Folded(props: Props & { openButton: Ref<HTMLButtonElement>; onPress: () => void }) {
  const { training, show, onFold, openButton, onPress } = props;
  const [css, theme] = useStyletron();
  const { data } = training;
  const auc = data?.validation.auc ?? data?.points.at(-1)?.val_auc;
  const button = css({
    ...theme.typography.LabelXSmall,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '3px',
    width: '58px',
    minHeight: '52px',
    padding: 0,
    border: 0,
    borderRadius: '12px',
    cursor: 'pointer',
    color: NEXUS_PALETTE.teal800,
    backgroundColor: 'transparent',
    ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
    ...FOCUS,
  });
  return (
    <div
      role="group"
      aria-label="Results, folded"
      className={css({
        display: 'flex',
        flex: '1 1 auto',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4px',
        padding: '4px 0',
        backgroundColor: NEXUS_PALETTE.white,
        [STACKED]: { flexDirection: 'row' },
      })}
    >
      <button
        ref={openButton}
        type="button"
        aria-label="Open the results"
        title="Open the results"
        onClick={() => {
          onPress();
          onFold(false);
        }}
        className={button}
      >
        <Icon name="unfold" />
      </button>
      {PANELS.map(({ id, name, icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            onPress();
            show({ panel: id });
          }}
          className={button}
        >
          <Icon name={icon} size={20} />
          {name}
        </button>
      ))}
      {data && (
        <span
          className={css({
            ...theme.typography.ParagraphXSmall,
            display: 'grid',
            justifyItems: 'center',
            textAlign: 'center',
            width: '54px',
            marginTop: '6px',
            paddingTop: '10px',
            borderTop: `1px solid ${NEXUS_PALETTE.teal100}`,
            color: '#3D5C65',
          })}
        >
          {data.name}
          {data.state !== 'finished' && <span>{stateOf(data).word}</span>}
          {auc !== undefined && (
            <>
              <strong className={css({ color: NEXUS_PALETTE.teal800 })}>
                {formatKpi(auc, 'ratio')}
              </strong>
              AUC
            </>
          )}
        </span>
      )}
    </div>
  );
}
