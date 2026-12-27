import { lazy, Suspense, useState } from 'react';
import { useStyletron } from 'baseui';

import { formatCount } from '../../../components/format';
import { Loading } from '../../../components/layout';
import { TextLink } from '../../../components/text-link';
import { useCanOpen } from '../../../sharing/open-share';
import { ABSENT_COLOR, COUNTRY_COLOR, HATCH_CSS, LINE_COLORS, Status } from '../marks';
import { LegendItem } from '../legend';
import {
  finding,
  mainVersion,
  missWord,
  shownName,
  stateSentence,
  stepWord,
  valueAt,
  versionName,
} from '../places';
import { formatValue } from '../scale';
import { StateTable } from './state-table';
import { StateTrend } from './state-trend';

import type { MapProps } from '../map-kinds';
import type { StateRow, Version } from '../places';
import type { TrendLine } from './state-trend';

// The shapes of the states weigh about 50 kB, so they load only with the map.
const StateMap = lazy(() => import('./state-map'));

const STACKED = '@media (max-width: 1180px)';
const SMALL = '@media (max-width: 760px)';

/** How good a model is in each of the 32 states, as clean shapes beside a table. */
export default function CountryMap(props: MapProps) {
  const [css, theme] = useStyletron();
  const canOpen = useCanOpen();
  const [hovered, setHovered] = useState<string>();
  const { view } = props;
  const { model, steps, index, step, shown, measure, difference, isDifference } = view;
  const { rows, row, chosen, choose, evaluation, limit, country, hasEvents } = view;
  const { scale, axis, levelAxis, format, valueFor, detailFor } = view;

  // --- Words ----------------------------------------------------------------------------
  const word = stepWord(steps);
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
  const title = main === null ? measure.label : `${measure.label} of ${shownName(shown)}`;
  const otherVersions =
    shown.kind === 'difference'
      ? [shown.newer, shown.older]
      : compared === undefined
        ? []
        : [compared];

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
                colorFor={(r) => view.colorFor(r.value) ?? ABSENT_COLOR}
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
              {evaluation && canOpen(`/p/${props.project.key}/evaluations/${evaluation.id}`) && (
                <TextLink to={`/p/${props.project.key}/evaluations/${evaluation.id}`}>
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
