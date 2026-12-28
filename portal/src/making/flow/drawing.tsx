import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { counted, daysWords, SPLIT_NAMES, SPLITS } from '../../data/words';
import { INK } from '../../pipelines/parts';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { FLOWING } from '../map/drawing';
import { productionPath } from '../paths';
import { Pills } from '../pills';
import { BigCard, CleanCard, ColumnTitle, LIT, SplitBox, Tickable, Zone } from './cards';
import { countFeatures, splitsWith, toggleFeature, toggleSource, whyNot } from './choice';
import { COLUMNS, layOut, WIDTH, wire } from './places';
import { canUse, isBehind, partsOf, stageOf, together } from './words';

import type { TableDetail, TableState } from '../../data/types';
import type { Choice } from './choice';
import type { SourceRow } from './places';
import type { Focus } from './words';

type Stage = 'clean' | 'features' | 'sets';
type Line = { id: string; d: string; isLit: boolean; stage: Stage };

const NUMBER = { fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums' } as const;
const TITLE = { fontSize: 16, lineHeight: '22px', fontWeight: 700, color: INK.strong } as const;
const wide = { display: 'flex', justifyContent: 'space-between', gap: 12, width: '100%' };

/** From the sources to the training set, as columns joined with lines. */
export function Drawing(props: {
  project: string;
  /** The model that learns; without one, there is nothing to train nor to put in production. */
  model: string | undefined;
  rows: { table: TableDetail; features: string[]; isOutcome: boolean }[];
  gold: TableDetail;
  training: TableDetail | undefined;
  choice: Choice;
  isChanged: boolean;
  canEdit: boolean;
  focus: Focus;
  onFocus: (focus: Focus) => void;
  onChange: (choice: Choice) => void;
}) {
  const [css] = useStyletron();
  const { gold, training, choice, canEdit, focus, onFocus, onChange } = props;
  const plan = layOut(props.rows);
  const look = (id: Focus) => ({ isSeen: focus === id, onLook: () => onFocus(id) });
  const isUsed = ({ source, isOutcome }: SourceRow) =>
    isOutcome ? choice.outcomes === source.key : Boolean(choice.features[source.key]?.length);

  const used = plan.rows.filter(isUsed).map(({ source }) => source);
  const states: Record<'sources' | 'clean' | 'gold' | 'sets', TableState> = {
    sources: used.every(({ levels }) => levels.bronze)
      ? together(used.map(() => 'ready'))
      : 'empty',
    clean: together(used.map(({ state }) => state)),
    gold: gold.state,
    sets: training?.state ?? 'empty',
  };
  const isMoving: Record<Stage, boolean> = {
    clean: states.clean === 'moving',
    features: states.gold === 'moving',
    sets: states.sets === 'moving',
  };
  const lines = linesOf(plan, choice, focus, isUsed);
  const parts = partsOf(training);
  const outcomes = plan.rows.filter((row) => row.isOutcome);

  return (
    <div className={css({ overflowX: 'auto', paddingBottom: '8px' })}>
      <div style={{ position: 'relative', width: WIDTH, height: plan.height }}>
        <Zone
          name="1. Data pipeline"
          place={{ left: 0, top: 0, width: 426, height: plan.height }}
        />
        <Zone
          name="2. Feature pipeline"
          place={{ left: 442, top: 0, width: 502, height: plan.height }}
        />
        <Zone
          name="3. Training pipeline"
          place={{ left: 972, top: 0, width: 388, height: plan.split.top + 124 }}
        />
        <Zone
          name="4. Production pipeline"
          place={{
            ...{ left: 972, top: plan.daily.top - 34, width: 388 },
            height: plan.height - plan.daily.top + 34,
          }}
        />
        <ColumnTitle title="Sources" left={COLUMNS.sources.left} state={stageOf(states.sources)} />
        <ColumnTitle title="Clean" left={COLUMNS.clean.left} state={stageOf(states.clean)} />
        <ColumnTitle title="Features" left={COLUMNS.features.left} state={stageOf(states.gold)} />
        <ColumnTitle title="Feature store" left={COLUMNS.store.left} state={stageOf(states.gold)} />
        <ColumnTitle
          title="Training, validation, test"
          left={COLUMNS.sets.left}
          state={
            isBehind(training, gold) && states.sets === 'ready'
              ? { mark: 'waiting', word: 'Made with older features' }
              : stageOf(states.sets)
          }
        />
        <svg
          aria-hidden
          width={WIDTH}
          height={plan.height}
          style={{ position: 'absolute', inset: 0 }}
        >
          {lines.map(({ id, d, isLit, stage }) => {
            const isLive = isMoving[stage];
            return (
              <path
                key={id}
                data-line={id}
                data-lit={isLit}
                d={d}
                fill="none"
                stroke={isLive ? '#257DE0' : isLit ? LIT : '#A9BEC6'}
                strokeWidth={isLive || isLit ? 2.6 : 1.5}
                strokeDasharray={isLive ? '7 7' : undefined}
                className={isLive ? css(FLOWING) : undefined}
              />
            );
          })}
        </svg>

        {plan.rows.map((row) => {
          const { source, isOutcome } = row;
          const why = whyNot(source);
          const isOn = isUsed(row);
          return (
            <div key={source.key} role="group" aria-label={source.name}>
              <Tickable
                {...look(`source:${source.key}`)}
                place={row.place}
                name={source.name}
                small={why ?? (isOutcome ? 'What happened later' : 'Files')}
                isOn={isOn}
                oneOf={isOutcome ? 'outcomes' : undefined}
                isLocked={!canEdit || (isOutcome ? outcomes.length < 2 : !isOn && !canUse(source))}
                onToggle={() =>
                  onChange(
                    isOutcome ? { ...choice, outcomes: source.key } : toggleSource(choice, source)
                  )
                }
              />
              <CleanCard
                place={row.clean}
                isOff={!isOn}
                title={source.levels.silver ? `Version ${source.levels.silver.number}` : 'Not yet'}
                small="silver"
                stopped={
                  source.state === 'stopped' && source.levels.bronze
                    ? `File ${source.levels.bronze.number} stopped`
                    : undefined
                }
              />
              {isOutcome ? (
                <Tickable
                  {...look(`outcome:${source.key}`)}
                  place={row.cards[0]}
                  name={source.outcome ?? 'Outcome'}
                  small="What the model predicts"
                  isCode
                  isOn={isOn}
                  isLocked
                  onToggle={() => undefined}
                />
              ) : (
                row.features.map((name, i) => (
                  <Tickable
                    key={name}
                    {...look(`feature:${source.key}/${name}`)}
                    place={row.cards[i]}
                    name={name}
                    isCode
                    isOn={choice.features[source.key]?.includes(name) ?? false}
                    isLocked={!canEdit || (!isOn && !canUse(source))}
                    onToggle={() => onChange(toggleFeature(choice, source, name))}
                  />
                ))
              )}
            </div>
          );
        })}

        <BigCard {...look('store')} place={plan.store} label={gold.name}>
          <span style={TITLE}>{gold.name}</span>
          <span
            style={{
              padding: '3px 11px',
              borderRadius: 999,
              backgroundColor: '#E3EFF3',
              color: INK.strong,
              fontWeight: 600,
            }}
          >
            {props.isChanged ? 'Changed' : storeWord(gold.state)}
          </span>
          <span>{gold.levels.gold ? `Version ${gold.levels.gold.number}` : 'No version yet'}</span>
          <span>{counted(countFeatures(choice), 'feature')}</span>
          <span>gold</span>
        </BigCard>

        {SPLIT_NAMES.map((split, i) => {
          const part = parts?.[split];
          return (
            <BigCard key={split} {...look(split)} place={plan.sets[i]} label={SPLITS[split].name}>
              <span style={wide}>
                <span style={TITLE}>{SPLITS[split].name}</span>
                <span style={{ ...NUMBER, color: INK.strong }}>
                  {part ? part.rows.toLocaleString('en-US') : '—'}
                </span>
              </span>
              <span>{part ? daysWords(part.days) : 'Not made yet'}</span>
              {split === 'test' && <span>Closed until you make a version</span>}
            </BigCard>
          );
        })}
        <SplitBox place={plan.split}>
          <span style={{ fontWeight: 600 }}>Training / validation, in %</span>
          <Pills
            label="Training and validation"
            options={splitsWith(choice.validation)}
            value={String(choice.validation)}
            isDisabled={!canEdit || !props.model}
            onChange={(share) => onChange({ ...choice, validation: Number(share) })}
          />
        </SplitBox>

        <Link
          to={props.model ? productionPath(props.project, props.model) : `/p/${props.project}`}
          style={{ position: 'absolute', ...plan.daily }}
          className={css({
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '0 18px',
            borderRadius: '10px',
            backgroundColor: '#FFFFFF',
            boxShadow: 'inset 0 0 0 1px #BCD3DA',
            color: INK.soft,
            fontSize: '14px',
            lineHeight: '19px',
            textDecoration: 'none',
            ':hover': { boxShadow: `inset 0 0 0 2px ${NEXUS_PALETTE.teal500}` },
            ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}` },
          })}
        >
          <span style={TITLE}>Score the customers</span>
          In production, with the same features
        </Link>
      </div>
    </div>
  );
}

function storeWord(state: TableState) {
  return (
    { empty: 'Not made yet', moving: 'Building', paused: 'Paused' }[state as string] ??
    (state === 'stopped' ? 'Stopped' : 'Ready')
  );
}

/** A line for each thing that is used. Those of the pressed card are lit, and drawn last. */
function linesOf(
  plan: ReturnType<typeof layOut>,
  choice: Choice,
  focus: Focus,
  isUsed: (row: SourceRow) => boolean
): Line[] {
  const lines: Line[] = [];
  const toStore = COLUMNS.store.left - 30;
  const toSets = COLUMNS.sets.left - 26;
  for (const row of plan.rows.filter(isUsed)) {
    const { key } = row.source;
    const isSource = focus === `source:${key}`;
    const cards = row.isOutcome
      ? [{ id: `outcome:${key}`, place: row.cards[0] }]
      : row.features.flatMap((name, i) =>
          choice.features[key]?.includes(name)
            ? [{ id: `feature:${key}/${name}`, place: row.cards[i] }]
            : []
        );
    lines.push({
      id: `${key}>clean`,
      d: wire(row.place, row.clean),
      isLit: isSource || cards.some(({ id }) => id === focus),
      stage: 'clean',
    });
    for (const { id, place } of cards) {
      const isLit = isSource || focus === id;
      lines.push({ id: `clean>${id}`, d: wire(row.clean, place), isLit, stage: 'features' });
      if (row.isOutcome) {
        // It goes straight to the training set, under the store: gold never has it.
        const [card, first] = [place, plan.sets[0]];
        const y = card.top + card.height / 2;
        lines.push({
          id: `${id}>sets`,
          d: `M${card.left + card.width} ${y}H${toSets - 12}Q${toSets} ${y} ${toSets} ${y - 12}V${first.top + 60}`,
          isLit,
          stage: 'sets',
        });
      } else {
        lines.push({
          id: `${id}>store`,
          d: wire(place, plan.store, toStore),
          isLit: isLit || focus === 'store',
          stage: 'features',
        });
      }
    }
  }
  plan.sets.forEach((place, i) =>
    lines.push({
      id: `store>${SPLIT_NAMES[i]}`,
      d: wire(plan.store, place, toSets),
      isLit: focus === 'store' || focus === SPLIT_NAMES[i],
      stage: 'sets',
    })
  );
  lines.push({
    id: 'store>daily',
    d: wire(plan.store, plan.daily, toSets),
    isLit: focus === 'store',
    stage: 'sets',
  });
  return lines.sort((a, b) => Number(a.isLit) - Number(b.isLit));
}
