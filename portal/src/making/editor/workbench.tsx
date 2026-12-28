import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useSearchParams } from 'react-router-dom';

import { useModel, useProject } from '../../api/hooks';
import { Problem } from '../../components/layout';
import { Trail } from '../../shell/trail';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { isMoving, useRestore, useSetKind, useTrain, useTraining, useTrainings } from '../hooks';
import { modelPath } from '../paths';
import { KindChoice, TrainButton } from '../trainings/controls';
import { LongChoice } from '../trainings/long';
import { useLong } from '../trainings/use-long';
import { STACKED } from './full-page';
import { Notice } from './notice';
import { PANELS, Results } from './results';
import { useAction } from './use-action';

import type { ReactNode } from 'react';
import type { FilesState, ModelKind, Workspace } from '../types';
import type { Panel } from './results';

/** What was done, and the copy that brings back what was there before. */
export type Undo = { said: string; code: string };

const FOLDED = 'nexus.editor.results-folded';

/** The way back, the name of the model, and what can be done with it. */
export function Head(props: { project: string; model: string; children?: ReactNode }) {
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

/** What is around the code, whichever the editor is: the kind of model, Train and the results. */
export function Workbench(props: {
  project: string;
  model: string;
  canEdit: boolean;
  state: FilesState;
  undo: Undo | null;
  setUndo: (undo: Undo | null) => void;
  /** Saves what is written. The API does it by itself for VS Code. */
  save?: () => Promise<void>;
  onKind?: (files: Workspace) => void;
  /** What to do when the editor does not work. */
  help?: ReactNode;
  children: ReactNode;
}) {
  const [css] = useStyletron();
  const { project, model, canEdit, state, undo, setUndo, save, onKind } = props;
  const [address, setAddress] = useSearchParams();
  const asked = PANELS.find((one) => one.id === address.get('panel'))?.id;
  // Who comes for one panel, as from Make version, sees it.
  const [isFolded, setIsFolded] = useState(
    () => !asked && window.localStorage.getItem(FOLDED) === 'yes'
  );
  const [last, setLast] = useState<Panel>('train');
  const panel = asked ?? last;
  const change = (alter: (now: URLSearchParams) => void) =>
    setAddress(
      (now) => {
        alter(now);
        return now;
      },
      { replace: true }
    );
  const folds = useRef(0);
  const fold = (next: boolean) => {
    folds.current += 1;
    setIsFolded(next);
    window.localStorage.setItem(FOLDED, next ? 'yes' : 'no');
    // The address would open it again after a reload.
    setLast(panel);
    if (next) change((now) => now.delete('panel'));
  };

  const list = useTrainings(project, model);
  const ours = (list.data?.trainings ?? []).filter((one) => one.source === 'editor');
  // The newest one when the page opens. One that another person starts later does not replace it.
  const [first, setFirst] = useState<string>();
  if (first === undefined && ours[0]) setFirst(ours[0].key);
  const key = address.get('training') ?? first;
  const training = useTraining(project, model, key);
  const show = (next: { training?: string; panel?: Panel }) => {
    if (isFolded) fold(false);
    change((now) => {
      if (next.training) now.set('training', next.training);
      if (next.panel) now.set('panel', next.panel);
    });
  };
  // Starting can take some seconds, and the person can be in another page by then.
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);

  const train = useTrain(project, model);
  const long = useLong(project, model, list.data);
  const restore = useRestore(project, model);
  const setKind = useSetKind(project, model);
  const start = useAction(async () => {
    await save?.();
    const before = folds.current;
    const started = await train.mutateAsync({ long: long.isLong });
    long.say(false);
    if (!isHere.current) return;
    // Who folded the results in the meantime wants them folded.
    if (folds.current === before) show({ training: started.key, panel: 'train' });
    else change((now) => now.set('training', started.key));
  });
  const bringBack = useAction(async () => {
    if (!undo) return;
    await save?.();
    const back = await restore.mutateAsync({ code: undo.code });
    // What was written since then went away too, so this can also be undone.
    setUndo(back.undo ? { said: 'The files are as they were before', code: back.undo } : null);
  });
  const chooseKind = useAction(async (kind: ModelKind) => {
    await save?.();
    const changed = await setKind.mutateAsync({ kind });
    if (changed.undo && changed.train_file) {
      setUndo({ said: `nexus.yaml now trains ${changed.train_file}`, code: changed.undo });
    }
    onKind?.(changed);
  });
  const isBusy =
    start.isGoing || ours.some(isMoving) || (training.data ? isMoving(training.data) : false);
  const cannotTrain = isBusy || chooseKind.isGoing || state.why_not !== null;
  const problem = start.error ?? chooseKind.error ?? bringBack.error;

  return (
    <>
      <Head project={project} model={model}>
        {canEdit && (
          <div
            className={css({
              display: 'grid',
              justifyItems: 'end',
              gap: '8px',
              [STACKED]: { justifyItems: 'start' },
            })}
          >
            <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
              <KindChoice
                kind={state.kind}
                isDisabled={isBusy || chooseKind.isGoing}
                onChoose={(kind) => chooseKind.run(kind)}
              />
              <TrainButton
                hasTrained={ours.length > 0}
                isStarting={start.isGoing}
                isDisabled={cannotTrain}
                onPress={() => start.run()}
              />
            </div>
            {long.isOffered && (
              <LongChoice isLong={long.isLong} isDisabled={cannotTrain} onSay={long.say} />
            )}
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
          gridTemplateColumns: `minmax(0, 1fr) ${isFolded ? '64px' : 'minmax(380px, 27%)'}`,
          gridTemplateRows: 'minmax(480px, 1fr)',
          minHeight: 0,
          [STACKED]: { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'none' },
        })}
      >
        <div
          className={css({
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            minHeight: 0,
          })}
        >
          {undo && (
            <Notice
              isWarning
              action={
                <span>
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
                </span>
              }
            >
              {undo.said}.
            </Notice>
          )}
          {canEdit && state.why_not && (
            <Notice isWarning>It cannot train now. {state.why_not}</Notice>
          )}
          {props.children}
        </div>
        <Results
          {...{ project, model, canEdit, state, list, training, panel, show, isFolded }}
          trainingKey={key}
          onFold={fold}
          help={props.help}
        />
      </div>
    </>
  );
}
