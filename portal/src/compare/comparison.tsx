import { useEffect, useMemo, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Notification } from 'baseui/notification';
import { useSearchParams } from 'react-router-dom';

import { useComparisonChanges } from '../api/hooks';
import { FormDialog } from '../components/form-dialog';
import { Problem, Section } from '../components/layout';
import { PictureChoice } from '../components/picture-choice';
import { PickOne } from '../tools/maps/map-filters';
import { CHART_KINDS, CHART_LIST, FIRST_CHARTS } from './chart-kinds';
import { ChartPicture } from './chart-pictures';
import { NameDialog } from './name-dialog';
import { ReportDialog } from './report-dialog';
import { haveDifferentRecords } from './runs';
import { VersionTable } from './version-table';

import type { ComparisonChart, ComparisonSettings, SavedComparison } from '../api/types';
import type { Run } from './runs';

/** The charts that compare the runs. A run keeps its colour in all of them. */
export function Comparison(props: {
  projectKey: string;
  runs: Run[];
  saved: SavedComparison | undefined;
  canEdit: boolean;
  onSaved: (id: number) => void;
}) {
  const [css, theme] = useStyletron();
  const { projectKey, runs, saved, canEdit } = props;
  const before = saved?.settings;
  const [hidden, setHidden] = useState(before?.hidden ?? []);
  const [baselineId, setBaselineId] = useState(before?.baseline ?? runs[0].id);
  const [charts, setCharts] = useState(
    () => before?.charts.filter((kind) => kind in CHART_KINDS) ?? FIRST_CHARTS
  );
  const [highlight, setHighlight] = useState<number>();
  const [dialog, setDialog] = useState<'chart' | 'save'>();
  const [added, setAdded] = useState<ComparisonChart>();
  const { save, change } = useComparisonChanges(projectKey);

  // The open report is in the address, so the Back button of the browser closes it.
  const [params, setParams] = useSearchParams();
  const opened = runs.findIndex((run) => String(run.id) === params.get('report'));
  const showReport = (id: number | undefined, options?: { replace: boolean }) =>
    setParams((now) => {
      const next = new URLSearchParams(now);
      if (id === undefined) next.delete('report');
      else next.set('report', String(id));
      return next;
    }, options);

  const visible = useMemo(() => runs.filter((run) => !hidden.includes(run.id)), [runs, hidden]);
  const baseline = runs.find((run) => run.id === baselineId) ?? runs[0];
  const missing = CHART_LIST.filter((kind) => !charts.includes(kind));
  const settings: ComparisonSettings = {
    evaluations: runs.map((run) => run.id),
    baseline: baseline.id,
    hidden,
    charts,
  };
  const isChanged = before !== undefined && fingerprint(settings) !== fingerprint(before);

  const toggle = (id: number) => {
    setHighlight(undefined);
    setHidden((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  };

  return (
    <>
      {haveDifferentRecords(visible) && (
        <Notification overrides={{ Body: { style: { width: 'auto', margin: '0 0 16px' } } }}>
          These evaluations use different records. Part of each difference can come from the
          records, not from the model.
        </Notification>
      )}
      <VersionTable
        projectKey={projectKey}
        runs={runs}
        hidden={hidden}
        onToggle={toggle}
        onHighlight={setHighlight}
        onOpen={(id) => showReport(id)}
      />
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          gap: theme.sizing.scale500,
          marginTop: theme.sizing.scale600,
        })}
      >
        <PickOne
          id="baseline"
          label="Compare against"
          options={runs.map((run) => ({ id: String(run.id), label: run.label }))}
          value={String(baseline.id)}
          onPick={(id) => setBaselineId(Number(id))}
        />
        <Button kind="secondary" disabled={!missing.length} onClick={() => setDialog('chart')}>
          Add a chart
        </Button>
        {canEdit && !saved && (
          <Button onClick={() => setDialog('save')}>Save this comparison</Button>
        )}
        {canEdit && saved && (
          <Button
            disabled={!isChanged}
            isLoading={change.isPending}
            onClick={() => change.mutate({ id: saved.id, settings })}
          >
            {isChanged ? 'Save changes' : 'Saved'}
          </Button>
        )}
      </div>
      {change.error ? <Problem error={change.error} /> : null}

      {charts.map((kind) => {
        const { label, about, Component } = CHART_KINDS[kind];
        return (
          <Arrival key={kind} isNew={kind === added}>
            <Section
              title={label}
              lead={about}
              action={
                <Button
                  kind="tertiary"
                  size="mini"
                  disabled={charts.length === 1}
                  aria-label={`Remove the chart ${label}`}
                  onClick={() => setCharts(charts.filter((other) => other !== kind))}
                >
                  Remove
                </Button>
              }
            >
              <Component
                projectKey={projectKey}
                runs={visible}
                baseline={baseline}
                highlight={highlight}
                onHighlight={setHighlight}
              />
            </Section>
          </Arrival>
        );
      })}

      {opened >= 0 && (
        <ReportDialog
          projectKey={projectKey}
          run={runs[opened]}
          next={runs[(opened + 1) % runs.length]}
          onOpen={(id) => showReport(id, { replace: true })}
          onClose={() => showReport(undefined, { replace: true })}
        />
      )}
      {dialog === 'chart' && (
        <AddChartDialog
          kinds={missing}
          onAdd={(kind) => {
            setCharts([...charts, kind]);
            setAdded(kind);
            setDialog(undefined);
          }}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === 'save' && (
        <NameDialog
          title="Save this comparison"
          about="Everyone in the project finds it in the Evaluations tab, with these evaluations and these charts."
          submitLabel="Save"
          isSaving={save.isPending}
          error={save.error}
          onSubmit={(name) =>
            save.mutate({ name, settings }, { onSuccess: ({ id }) => props.onSaved(id) })
          }
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}

function fingerprint({ evaluations, baseline, hidden, charts }: ComparisonSettings): string {
  return JSON.stringify([evaluations, baseline, [...hidden].sort(), charts]);
}

/** Brings a chart that was just added into view: it is the last one of a long page. */
function Arrival({ isNew, children }: { isNew: boolean; children: React.ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isNew) return;
    // The dialog gives the focus back to its button as it closes; this comes after that.
    const timer = setTimeout(() => {
      place.current?.focus({ preventScroll: true });
      place.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
    return () => clearTimeout(timer);
  }, [isNew]);
  return (
    <div ref={place} tabIndex={-1} style={{ outline: 'none' }}>
      {children}
    </div>
  );
}

function AddChartDialog(props: {
  kinds: ComparisonChart[];
  onAdd: (kind: ComparisonChart) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState(props.kinds[0]);
  return (
    <FormDialog
      title="Add a chart"
      submitLabel="Add chart"
      isWide
      isSaving={false}
      error={undefined}
      onSubmit={() => props.onAdd(kind)}
      onClose={props.onClose}
    >
      <PictureChoice
        name="chart-kind"
        legend="Kind of chart"
        value={kind}
        options={props.kinds.map((id) => ({
          id,
          label: CHART_KINDS[id].label,
          answers: CHART_KINDS[id].answers,
          picture: <ChartPicture kind={id} />,
        }))}
        onPick={setKind}
      />
    </FormDialog>
  );
}
