import { useMemo, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { HeadingXSmall, ParagraphSmall } from 'baseui/typography';

import { DataTable } from '../../components/data-table';
import { EmptyState, Panel } from '../../components/layout';
import { useOpenShare } from '../../sharing/open-share';
import { PickOne } from '../../tools/maps/map-filters';
import { canBeBetter } from '../runs';
import {
  atMostBox,
  bestBox,
  bestFirst,
  filesOf,
  formatOn,
  howManyBest,
  kpiAxis,
  mainKpis,
  mainSettings,
  passes,
  relations,
  settingAxes,
  shareOf,
  triedOn,
  valueOf,
} from './recipe';
import { RecipeLines, shade } from './recipe-lines';
import { InCommon, Relations } from './recipe-panels';
import { settingInfo } from './setting-names';

import type { ReactNode } from 'react';
import type { KpiHead, TrainingRun } from '../../api/types';
import type { Column } from '../../components/data-table';
import type { Axis, Boxes, Tried } from './recipe';

const FEWEST_RUNS = 3;
const ROWS = 10;

/** Which settings the good training runs have in common. */
export function RecipeFinder(props: {
  runs: TrainingRun[];
  kpis: KpiHead[];
  /** The file to open with, when runs were measured on it. */
  file?: string;
  /** The version to point at, from another chart. */
  version?: number | null;
}) {
  const share = useOpenShare();
  const files = useMemo(
    () => filesOf(props.runs).filter((file) => file.runs >= FEWEST_RUNS),
    [props.runs]
  );
  const [chosen, setChosen] = useState<string>();
  const wanted = chosen ?? props.file;
  const file = files.find((f) => f.name === wanted) ?? files[0];
  const [kpiName, setKpiName] = useState('');
  const kpis = props.kpis.filter(canBeBetter);

  const { runs, axes, settings } = useMemo(() => {
    const tried = file ? triedOn(props.runs, file.name) : [];
    return {
      runs: tried,
      axes: kpis.flatMap((kpi) => kpiAxis(kpi, tried) ?? []),
      settings: settingAxes(tried),
    };
    // `kpis` is made again on every draw, from this same list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.runs, props.kpis, file]);
  const kpi = axes.find((axis) => axis.kpi!.name === kpiName) ?? axes[0];

  if (!file || !kpi || !settings.length) {
    return (
      <EmptyState title="Not enough training runs yet">
        The recipe finder needs {FEWEST_RUNS} or more training runs, with different settings and
        measured on the same file.{' '}
        {!share
          ? 'Record them in MLflow, in the experiment of this model.'
          : share.kind === 'comparison' &&
            'Only the ones of the versions in this comparison were shared.'}
      </EmptyState>
    );
  }
  return (
    <Finder
      // Another file has other runs, so the boxes would not mean the same.
      key={file.name}
      runs={runs}
      kpi={kpi}
      kpiAxes={axes}
      allSettings={settings}
      version={props.version}
      pickers={
        <>
          <PickOne
            id="recipe-kpi"
            label="Colour and order by"
            options={axes.map((axis) => ({ id: axis.kpi!.name, label: axis.label }))}
            value={kpi.kpi!.name}
            onPick={setKpiName}
          />
          {files.length > 1 && (
            <PickOne
              id="recipe-file"
              label="Measured on"
              options={files.map((f) => ({ id: f.name, label: `${f.name} (${f.runs} runs)` }))}
              value={file.name}
              onPick={setChosen}
            />
          )}
        </>
      }
    />
  );
}

function Finder(props: {
  runs: Tried[];
  kpi: Axis;
  kpiAxes: Axis[];
  allSettings: Axis[];
  version: number | null | undefined;
  pickers: ReactNode;
}) {
  const { runs, kpi, kpiAxes, allSettings } = props;
  const [css, theme] = useStyletron();
  // Without boxes of their own, people see the best runs of the KPI they choose.
  const [ownBoxes, setBoxes] = useState<Boxes>();
  const [pointedHere, setPointed] = useState<string>();

  const ordered = useMemo(() => bestFirst(runs, kpi), [runs, kpi]);
  const kpis = useMemo(() => mainKpis(kpiAxes, kpi), [kpiAxes, kpi]);
  const settings = useMemo(
    () => mainSettings(allSettings, kpi, ordered),
    [allSettings, kpi, ordered]
  );
  const boxes = useMemo(() => ownBoxes ?? bestBox(ordered, kpi), [ownBoxes, ordered, kpi]);
  // A box stays in force also while its axis is not one of those drawn.
  const passing = useMemo(
    () => ordered.filter((run) => passes(run, [...allSettings, ...kpiAxes], boxes)),
    [ordered, allSettings, kpiAxes, boxes]
  );
  const passingIds = useMemo(() => new Set(passing.map((run) => run.id)), [passing]);
  const related = useMemo(() => relations(settings, kpi, ordered), [settings, kpi, ordered]);
  const pointed =
    pointedHere ??
    (props.version ? ordered.find((run) => run.version === props.version)?.id : undefined);

  const presets = settings.flatMap((axis) => {
    const preset = settingInfo(axis.key.slice(2)).preset;
    return preset && axis.low <= preset.atMost && preset.atMost < axis.high
      ? { label: preset.label, boxes: atMostBox(axis, preset.atMost) }
      : [];
  });
  const text = (axis: Axis, run: Tried) => {
    const value = valueOf(axis, run);
    return value === undefined ? '—' : formatOn(axis, value);
  };
  const columns: Column<Tried>[] = [
    {
      header: 'Run',
      narrow: true,
      cell: (run) => (
        <strong className={css({ display: 'flex', alignItems: 'center', gap: '10px' })}>
          <span
            aria-hidden="true"
            className={css({ width: '12px', height: '12px', borderRadius: '4px' })}
            style={{ backgroundColor: shade(shareOf(kpi, valueOf(kpi, run)!)) }}
          />
          {run.label}
        </strong>
      ),
    },
    ...[...kpis, ...settings].map((axis) => ({
      header: axis.label,
      align: 'right' as const,
      cell: (run: Tried) => (axis === kpi ? <strong>{text(axis, run)}</strong> : text(axis, run)),
    })),
  ];
  const [first, last] = [ordered[0], ordered[ordered.length - 1]];
  const pill = (label: string, onClick: () => void) => (
    <Button key={label} kind="secondary" size="compact" shape="pill" onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: theme.sizing.scale700,
      })}
    >
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: theme.sizing.scale600 })}>
        {props.pickers}
      </div>
      <Panel>
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: theme.sizing.scale400,
            marginBottom: theme.sizing.scale500,
          })}
        >
          <p
            aria-live="polite"
            className={css({ ...theme.typography.HeadingXSmall, flex: '1 1 240px', margin: 0 })}
          >
            {passing.length === ordered.length
              ? `All ${ordered.length} runs`
              : `${passing.length} of ${ordered.length} runs pass`}
          </p>
          {pill(`Best ${howManyBest(ordered.length)}`, () => setBoxes(undefined))}
          {presets.map((preset) => pill(preset.label, () => setBoxes(preset.boxes)))}
          {pill('Clear all', () => setBoxes({}))}
        </div>
        <RecipeLines
          settings={settings}
          kpis={kpis}
          colorBy={kpi}
          runs={ordered}
          passing={passingIds}
          boxes={boxes}
          onBoxes={setBoxes}
          pointed={pointed}
          onPoint={setPointed}
        />
        <div
          className={css({
            ...theme.typography.ParagraphXSmall,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: theme.sizing.scale400,
            marginTop: theme.sizing.scale300,
            color: theme.colors.contentSecondary,
          })}
        >
          <span>
            {kpi.label} {text(kpi, last)}
          </span>
          <span
            aria-hidden="true"
            className={css({ width: '160px', height: '10px', borderRadius: '5px' })}
            style={{ background: `linear-gradient(90deg, ${shade(0)}, ${shade(1)})` }}
          />
          <span>{text(kpi, first)}</span>
          {settings.length < allSettings.length && (
            <span>
              Showing the {settings.length} settings that go most with {kpi.label}, of{' '}
              {allSettings.length}.
            </span>
          )}
        </div>
      </Panel>

      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(440px, 100%), 1fr))',
          gap: theme.sizing.scale700,
        })}
      >
        <Part
          title="What the passing runs have in common"
          about="Each dot is a passing run. A narrow bar suggests that the setting matters."
        >
          <InCommon settings={settings} passing={passing} />
        </Part>
        <Part
          title={`What goes with a better ${kpi.label}`}
          about={
            related.length
              ? `Over ${ordered.length} runs. Grey bars are too weak to trust with this many runs.`
              : 'There are too few runs to say.'
          }
        >
          {related.length > 0 && <Relations relations={related} />}
        </Part>
      </div>

      <div>
        <HeadingXSmall as="h3" marginTop={0} marginBottom="scale500">
          Passing runs, best first
        </HeadingXSmall>
        {passing.length > 0 && (
          <DataTable
            caption="Passing runs, best first"
            columns={columns}
            rows={passing.slice(0, ROWS)}
            rowKey={(run) => run.id}
            onPoint={(run) => setPointed(run?.id)}
          />
        )}
        <ParagraphSmall color="contentSecondary" marginTop="scale500" marginBottom={0}>
          {!passing.length
            ? 'No run passes. Make a red box taller, or press an axis to remove its box.'
            : passing.length > ROWS
              ? `And ${passing.length - ROWS} more. Narrow an axis to see fewer.`
              : 'Point at a run to follow it through the chart.'}{' '}
          The best of many runs always looks a little better than it is: measure the one you choose
          on new records before you use it.
        </ParagraphSmall>
      </div>
    </div>
  );
}

function Part(props: { title: string; about: string; children: ReactNode }) {
  return (
    <Panel>
      <HeadingXSmall as="h3" marginTop={0} marginBottom="scale100">
        {props.title}
      </HeadingXSmall>
      <ParagraphSmall color="contentSecondary" marginTop={0} marginBottom="scale500">
        {props.about}
      </ParagraphSmall>
      {props.children}
    </Panel>
  );
}
