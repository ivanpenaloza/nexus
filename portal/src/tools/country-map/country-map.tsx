import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useStyletron } from 'baseui';
import { HeadingXSmall, ParagraphMedium } from 'baseui/typography';
import { useSearchParams } from 'react-router-dom';

import { useModels, usePlaces } from '../../api/hooks';
import { formatCount } from '../../components/format';
import { EmptyState, Loaded, Loading, Problem } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { PickOne, StepSlider, Switch } from './map-filters';
import { ABSENT_COLOR, COUNTRY_COLOR, HATCH_CSS, LINE_COLORS, Status } from './marks';
import {
  allValues,
  differenceOf,
  evaluationOf,
  finding,
  limitOf,
  mainVersion,
  measuresOf,
  missWord,
  shownName,
  stateRows,
  stateSentence,
  stepsOf,
  stepWord,
  valueAt,
  versionName,
  versionsOf,
  worstFirst,
} from './places';
import { axisOf, changeScale, colorOf, formatChange, formatValue, levelScale } from './scale';
import { STATE_CODES } from './states';
import { StateTable } from './state-table';
import { StateTrend } from './state-trend';

import type { Model, Places } from '../../api/types';
import type { Choice } from './map-filters';
import type { Shown, StateRow, Version } from './places';
import type { TrendLine } from './state-trend';

// The shapes of the states weigh about 50 kB, so they load only with the map.
const StateMap = lazy(() => import('./state-map'));

const PLAY_MS = 1200;
const DIFFERENCE = 'difference';
const STACKED = '@media (max-width: 1180px)';
const SMALL = '@media (max-width: 760px)';
const versionId = (version: Version) => (version === null ? 'none' : String(version));

type Entry = { model: Model; places: Places };

/** The map tab of a project: how good its models are in each state, month by month. */
export function CountryMap({ project }: { project: string }) {
  const models = useModels(project);
  return (
    <Loaded query={models}>{(loaded) => <LoadPlaces project={project} models={loaded} />}</Loaded>
  );
}

function LoadPlaces({ project, models }: { project: string; models: Model[] }) {
  const [params, setParams] = useSearchParams();
  const results = usePlaces(
    project,
    models.map((m) => m.key)
  );
  if (results.some((r) => r.isPending)) return <Loading />;

  const entries: Entry[] = results.flatMap(({ data }, i) => {
    const evaluations = data?.evaluations.filter((e) => e.regions.length) ?? [];
    return data && evaluations.length
      ? [{ model: models[i], places: { ...data, evaluations } }]
      : [];
  });
  const failed = results.find((r) => r.error);
  if (!entries.length && failed) return <Problem error={failed.error} />;
  if (!entries.length) {
    return (
      <EmptyState title="No places to show yet">
        The map shows the KPIs of a model in each state of Mexico. When you start an evaluation,
        choose the column with the two-digit state code (01 to 32) as “State code”. The states then
        appear here.
      </EmptyState>
    );
  }
  const entry = entries.find((e) => e.model.key === params.get('model')) ?? entries[0];
  return (
    <MapOfModel
      key={entry.model.key}
      project={project}
      entry={entry}
      models={entries.map((e) => ({ id: e.model.key, label: e.model.name }))}
      onModel={(model) => setParams({ tab: 'map', model }, { replace: true })}
    />
  );
}

function MapOfModel(props: {
  project: string;
  entry: Entry;
  models: Choice[];
  onModel: (key: string) => void;
}) {
  const [css, theme] = useStyletron();
  const [params, setParams] = useSearchParams();
  const [isPlaying, setIsPlaying] = useState(false);
  const [hovered, setHovered] = useState<string>();
  const { model, places } = props.entry;

  // --- What is chosen: the address says it, else a sensible start -----------------------
  const steps = useMemo(() => stepsOf(places.evaluations), [places]);
  const versions = useMemo(() => versionsOf(places.evaluations), [places]);
  const difference = useMemo(() => differenceOf(steps, model), [steps, model]);
  const measures = useMemo(() => measuresOf(places, model.model_type), [places, model]);

  const newest = places.evaluations[places.evaluations.length - 1];
  const measure =
    measures.find((m) => m.name === params.get('kpi')) ??
    measures.find((m) => newest.checks.some((c) => c.kpi === m.name)) ??
    measures[0];
  const versionParam = params.get('version');
  const shown: Shown = useMemo(() => {
    if (versionParam === DIFFERENCE && difference) return difference;
    const version = versions.find((v) => versionId(v) === versionParam);
    return { kind: 'version', version: version === undefined ? versions[0] : version };
  }, [versionParam, difference, versions]);

  const lastIndex = steps.length - 1;
  const lastWithVersion = steps.reduce(
    (found, step, i) => (evaluationOf(step, mainVersion(shown)) ? i : found),
    lastIndex
  );
  const fromAddress = steps.findIndex((s) => s.key === params.get('month'));
  const index = fromAddress >= 0 ? fromAddress : lastWithVersion;
  const step = steps[index];

  const rows = stateRows(step, shown, measure);
  // The first choice rests on the newest month, so that it stays put while the months play.
  const worst =
    worstFirst(stateRows(steps[lastWithVersion], shown, measure), measure)[0]?.code ??
    rows.find((r) => r.status !== 'absent')?.code ??
    STATE_CODES[0];
  const stateParam = params.get('state') ?? '';
  const chosen = STATE_CODES.includes(stateParam) ? stateParam : worst;
  const row = rows.find((r) => r.code === chosen)!;

  const change = useCallback(
    (values: Record<string, string>) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          Object.entries(values).forEach(([key, value]) => next.set(key, value));
          return next;
        },
        { replace: true }
      ),
    [setParams]
  );
  const choose = (state: string) => change({ state });

  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = setTimeout(() => {
      const next = Math.min(index + 1, lastIndex);
      if (next === lastIndex) setIsPlaying(false);
      change({ month: steps[next].key });
    }, PLAY_MS);
    return () => clearTimeout(timer);
  }, [isPlaying, index, lastIndex, steps, change]);

  const handlePlay = () => {
    if (!isPlaying && index === lastIndex) change({ month: steps[0].key });
    setIsPlaying(!isPlaying);
  };

  // --- Colours and axes: from all months and versions, so that they never move ------------
  const isDifference = shown.kind === 'difference';
  const levels = useMemo(
    () => versions.map((version): Shown => ({ kind: 'version', version })),
    [versions]
  );
  const limit = limitOf(step, shown, measure);
  const country = valueAt(step, shown, measure);
  const { scale, axis, levelAxis } = useMemo(() => {
    const level = allValues(steps, levels, measure);
    const limits = steps.flatMap((s) =>
      levels.flatMap((l) => limitOf(s, l, measure)?.threshold ?? [])
    );
    const levelAxis = level.length ? axisOf([...level, ...limits], measure.unit, false) : undefined;
    if (!isDifference) {
      const scale = level.length ? levelScale(level, measure.unit) : undefined;
      return { scale, axis: levelAxis, levelAxis };
    }
    const changes = allValues(steps, [shown], measure);
    if (!changes.length) return { scale: undefined, axis: undefined, levelAxis };
    const reach = Math.max(...changes.map(Math.abs));
    return {
      scale: changeScale(changes, measure.unit, measure.better !== 'lower'),
      axis: axisOf([-reach, reach], measure.unit, true),
      levelAxis,
    };
  }, [steps, levels, measure, shown, isDifference]);

  // --- Words ----------------------------------------------------------------------------
  const word = stepWord(steps);
  const inProduction = model.versions.find((v) => v.stage === 'production')?.version;
  const format = (value: number) =>
    isDifference ? formatChange(value, measure.unit) : formatValue(value, measure.unit);
  const valueFor = (r: StateRow) => {
    if (r.value !== null) return format(r.value);
    if (r.status === 'few') return 'Too few';
    return evaluationOf(step, mainVersion(shown)) ? 'Under 5' : 'No data';
  };
  const detailFor = (r: StateRow) =>
    [
      r.missesLimit && limit ? missWord(limit).toLowerCase() : undefined,
      r.events === null ? undefined : `${formatCount(r.events)} events`,
      r.rows === null ? 'no records to show' : `${formatCount(r.rows)} records`,
    ]
      .filter(Boolean)
      .join(', ');

  const tableNote = [
    measure.description,
    isDifference
      ? measure.better && 'Orange: the newer version is worse. Blue: it is better.'
      : limit
        ? `Lines across: red, the limit of ${format(limit.threshold)}${country === null ? '' : `; grey, the country at ${format(country)}`}.`
        : country !== null && `Line across: the country at ${format(country)}.`,
  ]
    .filter(Boolean)
    .join(' ');

  // The chosen version in teal; next to it the one it is compared with.
  const main = mainVersion(shown);
  const compared = difference && (main === difference.newer ? difference.older : difference.newer);
  const trendOf = (version: Version, code?: string) =>
    steps.map((s) => valueAt(s, { kind: 'version', version }, measure, code));
  const trend: TrendLine[] = [
    { name: versionName(main), color: LINE_COLORS[0], isMain: true, values: trendOf(main, chosen) },
    ...(compared === undefined
      ? []
      : [
          {
            name: versionName(compared),
            color: LINE_COLORS[1],
            values: trendOf(compared, chosen),
          },
        ]),
    { name: 'Whole country', color: COUNTRY_COLOR, isDashed: true, values: trendOf(main) },
  ];
  const evaluation = evaluationOf(step, main);
  const title = main === null ? measure.label : `${measure.label} of ${shownName(shown)}`;
  const otherVersions = isDifference
    ? [shown.newer, shown.older]
    : compared === undefined
      ? []
      : [compared];
  const hasEvents = places.evaluations.some((e) => e.events !== null);

  const card = {
    position: 'relative',
    overflow: 'hidden',
    minWidth: 0,
    borderRadius: theme.borders.radius400,
    border: `1px solid ${theme.colors.borderOpaque}`,
    backgroundColor: theme.colors.backgroundPrimary,
  } as const;

  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '18px' })}>
      <div>
        <HeadingXSmall as="h2" margin={0}>
          {model.name}, by state
        </HeadingXSmall>
        <ParagraphMedium
          marginTop="scale100"
          marginBottom={0}
          aria-live={isPlaying ? 'off' : 'polite'}
        >
          {finding(step, shown, measure)}
        </ParagraphMedium>
      </div>

      <div
        className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: '14px 24px' })}
      >
        {props.models.length > 1 && (
          <PickOne
            id="map-model"
            label="Model"
            options={props.models}
            value={model.key}
            onPick={props.onModel}
          />
        )}
        <StepSlider
          word={word}
          steps={steps}
          index={index}
          isPlaying={isPlaying}
          onPlay={handlePlay}
          onMove={(next) => {
            setIsPlaying(false);
            change({ month: steps[next].key });
          }}
        />
        <PickOne
          id="map-kpi"
          label="Show"
          options={measures.map((m) => ({ id: m.name, label: m.label }))}
          value={measure.name}
          onPick={(kpi) => change({ kpi })}
        />
        {versions.length > 1 && (
          <Switch
            id="map-version"
            label="Version"
            options={[
              ...versions.map((v) => ({
                id: versionId(v),
                label: `${versionName(v)}${v !== null && v === inProduction ? ', in production' : ''}`,
              })),
              ...(difference ? [{ id: DIFFERENCE, label: 'Difference' }] : []),
            ]}
            value={isDifference ? DIFFERENCE : versionId(shown.version)}
            onPick={(version) => change({ version })}
          />
        )}
      </div>

      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
          gap: '20px',
          [STACKED]: { gridTemplateColumns: 'minmax(0, 1fr)' },
        })}
      >
        <section aria-label="Map" className={css(card)}>
          <div
            className={css({
              position: 'relative',
              paddingTop: '10px',
              backgroundColor: '#F3F8FA',
              [SMALL]: { paddingBottom: '2px' },
            })}
          >
            <Suspense
              fallback={
                <div className={css({ aspectRatio: '1000 / 667' })}>
                  <Loading />
                </div>
              }
            >
              <StateMap
                label={`States of Mexico, ${title}`}
                rows={rows}
                chosen={chosen}
                hovered={hovered}
                colorFor={(r) =>
                  scale && r.value !== null ? colorOf(scale, r.value) : ABSENT_COLOR
                }
                valueFor={valueFor}
                detailFor={detailFor}
                onChoose={choose}
                onHover={setHovered}
              />
            </Suspense>
            <div
              className={css({
                position: 'absolute',
                right: '16px',
                top: '16px',
                boxSizing: 'border-box',
                width: '30%',
                minWidth: '236px',
                padding: '14px 16px',
                borderRadius: '14px',
                backgroundColor: theme.colors.backgroundPrimary,
                boxShadow: '0 0 0 1px #BCD2D9',
                [SMALL]: { position: 'static', width: 'auto', margin: '12px 14px' },
              })}
            >
              <h3 className={css({ ...theme.typography.LabelMedium, fontWeight: 700, margin: 0 })}>
                {row.name}
              </h3>
              <div
                className={css({
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '4px 12px',
                  margin: '6px 0 8px',
                })}
              >
                {row.value !== null && (
                  <span
                    className={css({
                      fontSize: isDifference ? '28px' : '34px',
                      lineHeight: '38px',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                      fontVariantNumeric: 'tabular-nums',
                    })}
                  >
                    {format(row.value)}
                  </span>
                )}
                {row.status !== 'measured' ? (
                  <Status kind="few">{row.status === 'few' ? 'Too few' : valueFor(row)}</Status>
                ) : (
                  limit &&
                  (row.missesLimit ? (
                    <Status kind="warning">{missWord(limit)}</Status>
                  ) : (
                    <Status kind="good">Meets the limit</Status>
                  ))
                )}
              </div>
              <Facts
                facts={otherVersions.map((v) => [
                  versionName(v),
                  formatValue(
                    valueAt(step, { kind: 'version', version: v }, measure, chosen),
                    measure.unit
                  ),
                ])}
                row={row}
                averageScore={
                  measure.name === 'average_score' || row.averageScore === null
                    ? undefined
                    : formatValue(
                        row.averageScore,
                        model.model_type === 'binary' ? 'ratio' : 'number'
                      )
                }
              />
            </div>
          </div>

          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '8px 14px',
              padding: '10px 20px',
              fontSize: '13px',
              lineHeight: '18px',
              borderBottom: `1px solid ${theme.colors.borderOpaque}`,
            })}
          >
            <strong>{isDifference ? `Change of ${measure.label}` : measure.label}</strong>
            {scale?.classes.map((c) => (
              <LegendItem key={c.label} background={c.color} label={c.label} />
            ))}
            {rows.some((r) => r.status === 'few') && (
              <LegendItem
                background={HATCH_CSS}
                label={hasEvents ? 'Too few events' : 'Too few records'}
              />
            )}
            {evaluation && rows.some((r) => r.status === 'absent') && (
              <LegendItem background={ABSENT_COLOR} label="Under 5 records" />
            )}
          </div>

          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '16px 24px',
              padding: '16px 20px',
            })}
          >
            <div className={css({ flex: '1 1 220px', fontSize: '15px', lineHeight: '22px' })}>
              <p className={css({ margin: '0 0 10px' })}>
                <strong>{row.name}.</strong>{' '}
                {evaluation
                  ? stateSentence(row, country, measure, shown)
                  : finding(step, shown, measure)}
              </p>
              {evaluation && (
                <TextLink to={`/p/${props.project}/evaluations/${evaluation.id}`}>
                  Open the evaluation
                </TextLink>
              )}
            </div>
            {steps.length > 1 && levelAxis && (
              <StateTrend
                title={`${row.name}, ${measure.label} by ${word.toLowerCase()}`}
                steps={steps}
                index={index}
                axis={levelAxis}
                lines={trend}
                format={(value) => formatValue(value, measure.unit)}
              />
            )}
          </div>
        </section>

        <section aria-label="States in order" className={css(card)}>
          <StateTable
            key={`${measure.name}-${isDifference}`}
            title={title}
            note={tableNote}
            valueHeader={isDifference ? 'Change' : measure.label}
            rows={rows}
            chosen={chosen}
            hovered={hovered}
            isLowFirst={measure.better === 'higher'}
            axis={axis}
            missLabel={limit?.operator.startsWith('>') ? 'Under' : 'Over'}
            lines={
              isDifference
                ? [{ at: 0, kind: 'zero' }]
                : [
                    ...(limit ? [{ at: limit.threshold, kind: 'limit' as const }] : []),
                    ...(country === null ? [] : [{ at: country, kind: 'country' as const }]),
                  ]
            }
            valueFor={valueFor}
            dotFor={(r) =>
              r.missesLimit
                ? '#C48500'
                : isDifference && scale && r.value !== null
                  ? r.value === 0
                    ? COUNTRY_COLOR
                    : scale.classes[r.value < 0 ? 0 : scale.classes.length - 1].color
                  : '#003746'
            }
            onChoose={choose}
            onHover={setHovered}
          />
        </section>
      </div>

      <p className={css({ margin: 0, fontSize: '13px', lineHeight: '19px', color: '#3D5C65' })}>
        States: INEGI, Marco Geoestadístico, December 2025, simplified. The colours keep the same
        steps in every month and version. Places with fewer than 5 records are hidden to protect
        customers.
      </p>
    </div>
  );
}

function LegendItem({ background, label }: { background: string; label: string }) {
  const [css] = useStyletron();
  return (
    <span className={css({ display: 'inline-flex', alignItems: 'center', gap: '6px' })}>
      <span
        className={css({
          width: '22px',
          height: '14px',
          borderRadius: '3px',
          background,
          boxShadow: 'inset 0 0 0 1px rgba(0, 55, 70, .25)',
        })}
      />
      {label}
    </span>
  );
}

/** The numbers of the chosen state, as pairs of a name and a value. */
function Facts(props: {
  facts: [string, string][];
  row: StateRow;
  averageScore: string | undefined;
}) {
  const [css] = useStyletron();
  const { events, rows } = props.row;
  const all = [
    ...props.facts,
    ...(events === null ? [] : [['Events', formatCount(events)] as const]),
    ['Records', rows === null ? 'not shown' : formatCount(rows)] as const,
    ...(props.averageScore ? [['Average score', props.averageScore] as const] : []),
  ];
  return (
    <dl
      className={css({
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        gap: '3px 12px',
        margin: 0,
        fontSize: '13px',
        lineHeight: '18px',
        fontVariantNumeric: 'tabular-nums',
      })}
    >
      {all.map(([name, value]) => (
        <div key={name} className={css({ display: 'contents' })}>
          <dt className={css({ color: '#3D5C65' })}>{name}</dt>
          <dd className={css({ margin: 0, textAlign: 'right', fontWeight: 600 })}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
