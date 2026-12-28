import { useStyletron } from 'baseui';

import { BAR_COLORS } from '../marks';
import { INK } from '../parts';
import { lasted, minutes, secondsOf, shortDay, timeLimit } from '../time';
import { neighboursOf, triesWords } from './pipeline-details';
import { timeScale } from './scale';
import { Facts } from './table';
import { Lead, Note, PADDING, SmallTitle } from './ui';
import { counted, isAgain, settingText } from './words';

import type { BlockInfo, PipelineDetail, RunRow } from '../types';

const HEIGHT = 130;
const TOP = 26;

/** What a block does and how it went in each run. */
export function BlockOverview(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  info: BlockInfo;
  now: number;
}) {
  const { pipeline, runs, info, now } = props;
  const cells = runs.flatMap((run) => run.cells.filter((cell) => cell.id === info.id));
  const failed = cells.filter((cell) => cell.state === 'failed').length;
  const again = cells.filter(isAgain).length;
  const { before, after } = neighboursOf(pipeline, info.id);
  return (
    <>
      <Lead>
        {info.about}
        {info.usual_seconds !== null && ` Usually ${lasted(info.usual_seconds)}.`}
        {failed > 0 && ` It failed in ${counted(failed, 'run')}.`}
        {again > 0 && ` It needed more than one try in ${counted(again, 'run')}.`}
      </Lead>
      <TimesChart runs={runs} info={info} now={now} />
      <Facts
        caption={`About ${info.title}`}
        facts={[
          { name: 'Starts after', value: before },
          { name: 'Goes to', value: after },
          { name: 'Tries', value: triesWords(pipeline) },
          {
            name: 'Places it takes',
            value: `${info.places} (${(info.places * 512).toLocaleString('en-US')} MB)`,
          },
          { name: 'At most', value: timeLimit(info.timeout_minutes) },
        ]}
      />
    </>
  );
}

function TimesChart(props: { runs: RunRow[]; info: BlockInfo; now: number }) {
  const [css] = useStyletron();
  const { runs, info, now } = props;
  const times = runs.map((run) => {
    const cell = run.cells.find((one) => one.id === info.id);
    const seconds = cell && (cell.seconds ?? secondsOf(cell, now));
    return { run, cell, seconds: seconds ?? null };
  });
  const known = times.flatMap(({ seconds }) => (seconds === null ? [] : [seconds]));
  if (!known.length) return <Note>Its times appear here after the first run.</Note>;
  const scale = timeScale(known, info.usual_seconds);
  const y = (seconds: number) => TOP + HEIGHT * (1 - Math.min(seconds, scale.top) / scale.top);
  const step = 100 / runs.length;
  const cut = times.filter(({ seconds }) => seconds !== null && scale.isCut(seconds));
  const base = TOP + HEIGHT;
  return (
    <>
      <SmallTitle>How long it took in each run</SmallTitle>
      <div className={css({ padding: `0 ${PADDING}px 12px 68px` })}>
        <svg
          role="img"
          aria-label={`${info.title} in each run, from ${lasted(Math.min(...known))} to ${lasted(Math.max(...known))}`}
          width="100%"
          height={base + 24}
          style={{ display: 'block', overflow: 'visible', fontSize: 13 }}
        >
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line x2="100%" y1={y(tick)} y2={y(tick)} stroke="#E3ECEE" />
              <text x={-10} y={y(tick) + 4} textAnchor="end" fill={INK.faint}>
                {minutes(tick)}
              </text>
            </g>
          ))}
          {times.map(
            ({ run, cell, seconds }, i) =>
              seconds !== null && (
                <rect
                  key={run.number}
                  x={`${(i + 0.14) * step}%`}
                  y={y(seconds)}
                  width={`${Math.min(step * 0.72, 6)}%`}
                  height={Math.max(2, base - y(seconds))}
                  rx={2}
                  fill={
                    cell?.state === 'running'
                      ? BAR_COLORS.running
                      : cell?.state === 'failed'
                        ? BAR_COLORS.failed
                        : BAR_COLORS.succeeded
                  }
                >
                  <title>{`Run ${run.number}, ${shortDay(run.as_of)}: ${lasted(seconds)}`}</title>
                </rect>
              )
          )}
          {info.usual_seconds !== null && (
            <line
              x2="100%"
              y1={y(info.usual_seconds)}
              y2={y(info.usual_seconds)}
              stroke={INK.strong}
              strokeDasharray="3 3"
            />
          )}
          <text y={base + 19} fill={INK.faint}>
            {shortDay(runs[0].as_of)}
          </text>
          {runs.length > 1 && (
            <text x="100%" y={base + 19} textAnchor="end" fill={INK.faint}>
              {shortDay(runs[runs.length - 1].as_of)}
            </text>
          )}
          {cut.length > 0 && (
            <text x="100%" y={12} textAnchor="end" fontWeight={700} fill={INK.strong}>
              {`${shortDay(cut[cut.length - 1].run.as_of)} took ${lasted(cut[cut.length - 1].seconds ?? 0)}, bar cut`}
            </text>
          )}
        </svg>
      </div>
    </>
  );
}

export function BlockSettings({ info }: { info: BlockInfo }) {
  if (!info.fields.length) return <Note>This block has no settings.</Note>;
  return (
    <>
      <Facts
        hasAirflow
        caption={`Settings of ${info.title}`}
        facts={info.fields.map((field) => ({
          name: field.label,
          value: settingText(field, field.value),
          airflow: field.name,
        }))}
      />
      {info.fields.some((field) => field.per_run) && (
        <Note>
          These can be changed for a single run when you start it:{' '}
          {info.fields
            .filter((field) => field.per_run)
            .map((field) => field.label)
            .join('. ')}
          .
        </Note>
      )}
    </>
  );
}
