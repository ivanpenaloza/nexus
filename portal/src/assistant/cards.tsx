import { useRef } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { formatCount, formatKpi, formatPeriod } from '../components/format';
import { Problem } from '../components/layout';
import { TextLink } from '../components/text-link';
import { SERIES } from '../theme/chart-colors';
import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { useDecide } from './hooks';

import type { ReactNode } from 'react';
import type { Unit } from '../api/types';
import type { Card, ComparisonCard, Proposal, RankingCard } from './types';

/** Something the assistant shows under what it says: a chart, a change to confirm, a screen. */
export function AnswerCard(props: {
  card: Card;
  chatId: number | undefined;
  /** The answer is still being written. */
  isLive: boolean;
  onPrint: (to: string) => void;
}) {
  const { card } = props;
  switch (card.kind) {
    case 'ranking':
      return <Ranking card={card} />;
    case 'comparison':
      return <Comparison card={card} />;
    case 'proposal':
      return <Change proposal={card.proposal} chatId={props.chatId} isLive={props.isLive} />;
    case 'print':
      return <Paper title={card.title} onPrint={() => props.onPrint(card.to)} />;
    case 'go':
      return (
        <div>
          Opened <TextLink to={card.to}>{card.title}</TextLink>
        </div>
      );
    default:
      return null;
  }
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <section
      aria-label={title}
      className={css({
        display: 'grid',
        gap: '12px',
        padding: '16px',
        border: '1px solid #C4D9DF',
        borderRadius: '14px',
        backgroundColor: theme.colors.backgroundPrimary,
        fontSize: '15px',
        lineHeight: 1.4,
      })}
    >
      <div className={css({ fontWeight: 600, overflowWrap: 'anywhere' })}>{title}</div>
      {children}
    </section>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div className={css({ fontSize: '14px', color: theme.colors.contentSecondary })}>
      {children}
    </div>
  );
}

type Bar = { key: string; label: string; value: number | null; colour: string };

/** Bars from zero, each one with its value, so the length is never the only thing to read. */
function Bars({ bars, unit }: { bars: Bar[]; unit: Unit }) {
  const [css] = useStyletron();
  const longest = Math.max(...bars.map((bar) => Math.abs(bar.value ?? 0)));
  // A ratio is out of 100%, unless every bar would be too short to compare.
  const whole = unit === 'ratio' && longest > 0.3 ? 1 : longest / 0.95 || 1;
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(60px, auto) minmax(60px, 1fr) auto',
        gap: '8px 10px',
        alignItems: 'center',
      })}
    >
      {bars.map((bar) => (
        <div key={bar.key} className={css({ display: 'contents' })}>
          <span className={css({ maxWidth: '150px', overflowWrap: 'anywhere' })}>{bar.label}</span>
          <span
            aria-hidden="true"
            style={{
              width: `${(Math.abs(bar.value ?? 0) / whole) * 100}%`,
              backgroundColor: bar.colour,
            }}
            className={css({ height: '18px', borderRadius: '4px' })}
          />
          <span className={css({ textAlign: 'right', fontVariantNumeric: 'tabular-nums' })}>
            {formatKpi(bar.value, unit)}
          </span>
        </div>
      ))}
    </div>
  );
}

type Dated = { records: number; records_from: string | null; records_to: string | null };

function onRecords({ records, records_from: from, records_to: to }: Dated): string {
  const first = from ?? to;
  const days = first ? `, ${formatPeriod(first, to ?? first)}` : '';
  return `${formatCount(records)} records of test data${days}`;
}

/** The part of the names that tells the bars apart: only the versions, when the model is one. */
function shortNames(names: string[]): string[] {
  const parts = names.map((name) => /^(.*) v(\d+)$/.exec(name));
  const isOneModel = parts.every((part) => part && part[1] === parts[0]?.[1]);
  return isOneModel ? parts.map((part) => `Version ${part?.[2]}`) : names;
}

function Ranking({ card }: { card: RankingCard }) {
  const { kpi, rows, lead, limits, left_out: leftOut, elsewhere } = card;
  const names = shortNames(rows.map((row) => row.version));
  return (
    <Frame title={card.title}>
      <Quiet>{onRecords(card.records)}</Quiet>
      <Bars
        unit={kpi.unit}
        bars={rows.map((row, i) => ({
          key: String(row.id),
          label: names[i],
          value: row.value,
          colour: SERIES[i % SERIES.length],
        }))}
      />
      {lead && (
        <Quiet>
          Difference between the first two: {points(lead.difference, kpi.unit)}. With other records
          it would be between {points(lead.from, kpi.unit)} and {points(lead.to, kpi.unit)}
          {lead.could_be_luck ? ', so it could be luck.' : '.'}
        </Quiet>
      )}
      {limits.length > 0 && (
        <Quiet>
          Only with{' '}
          {limits.map((one) => `${one.kpi.toUpperCase()} ${one.operator} ${one.value}`).join(', ')}
        </Quiet>
      )}
      {leftOut.map((one) => (
        <Quiet key={one.version}>
          {one.version}: {one.why}
        </Quiet>
      ))}
      {elsewhere.length > 0 && <Quiet>Not measured on these records: {elsewhere.join(', ')}</Quiet>}
      <TextLink to={card.to}>{rows.length > 1 ? 'Open in Compare' : 'Open the report'}</TextLink>
    </Frame>
  );
}

function points(value: number, unit: Unit): string {
  if (unit !== 'ratio' && unit !== 'percent') return formatKpi(value, unit);
  return `${(value * 100).toFixed(1)} points`;
}

function Comparison({ card }: { card: ComparisonCard }) {
  const [css] = useStyletron();
  const { evaluations, kpis, same_records: isSame } = card;
  const versions = shortNames(evaluations.map((one) => one.version));
  const isRepeated = new Set(versions).size < versions.length;
  return (
    <Frame title={card.title}>
      <Quiet>
        {isSame
          ? onRecords(evaluations[0])
          : 'Test data. These evaluations use different records, so part of each difference can come from them.'}
      </Quiet>
      {kpis.map((kpi) => (
        <div key={kpi.name} className={css({ display: 'grid', gap: '6px' })}>
          <div className={css({ fontSize: '14px', fontWeight: 600 })}>{kpi.label}</div>
          <Bars
            unit={kpi.unit}
            bars={evaluations.map((one, i) => ({
              key: String(one.id),
              label: isRepeated ? `${versions[i]}, ${one.name}` : versions[i],
              value: kpi.values[i],
              colour: SERIES[i % SERIES.length],
            }))}
          />
        </div>
      ))}
      <TextLink to={card.to}>Open in Compare</TextLink>
    </Frame>
  );
}

const DECIDED: Record<Exclude<Proposal['state'], 'open'>, string> = {
  confirmed: 'Done.',
  cancelled: 'Cancelled. Nothing changed.',
  failed: 'It could not be done.',
  expired: 'This waited too long, so it can no longer be confirmed. Ask again.',
};

/** Nothing changes until the person presses the button here. */
function Change(props: { proposal: Proposal; chatId: number | undefined; isLive: boolean }) {
  const [css] = useStyletron();
  const { proposal, chatId, isLive } = props;
  const decide = useDecide(chatId);
  const { state } = proposal;
  const isSent = useRef(false); // a double click is one decision
  const send = (does: 'confirm' | 'cancel') => {
    if (isSent.current) return;
    isSent.current = true;
    decide.mutate({ id: proposal.id, does }, { onError: () => (isSent.current = false) });
  };
  return (
    <Frame title={proposal.title}>
      {proposal.lines.length > 0 && (
        <ul
          className={css({ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '4px' })}
        >
          {proposal.lines.map((line, i) => (
            <li key={i} className={css({ overflowWrap: 'anywhere' })}>
              {line}
            </li>
          ))}
        </ul>
      )}
      {state === 'open' ? (
        <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
          <Button
            size="compact"
            disabled={isLive || decide.isPending}
            isLoading={decide.isPending && decide.variables.does === 'confirm'}
            onClick={() => send('confirm')}
          >
            {proposal.button}
          </Button>
          <Button
            size="compact"
            kind="secondary"
            disabled={isLive || decide.isPending}
            onClick={() => send('cancel')}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <div
          role="status"
          className={css({
            fontWeight: 600,
            color:
              state === 'confirmed'
                ? '#0F5C3B'
                : state === 'failed'
                  ? '#8A0031'
                  : NEXUS_PALETTE.teal800,
          })}
        >
          {proposal.result || DECIDED[state]}
        </div>
      )}
      {decide.error && state === 'open' ? <Problem error={decide.error} /> : null}
      {state === 'confirmed' && proposal.to && <TextLink to={proposal.to}>Open it</TextLink>}
    </Frame>
  );
}

function Paper({ title, onPrint }: { title: string; onPrint: () => void }) {
  const [css] = useStyletron();
  const line = (height: number, colour: string) => (
    <i style={{ height: `${height}px`, backgroundColor: colour }} />
  );
  return (
    <Frame title={title}>
      <div className={css({ display: 'flex', gap: '14px', alignItems: 'center' })}>
        <span
          aria-hidden="true"
          className={css({
            flex: 'none',
            boxSizing: 'border-box',
            width: '58px',
            height: '44px',
            padding: '6px 7px',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            border: '1px solid #A9C6CE',
            borderRadius: '3px',
          })}
        >
          {line(4, NEXUS_PALETTE.teal800)}
          {line(11, SERIES[0])}
          {line(7, SERIES[1])}
          {line(2, '#C4D9DF')}
        </span>
        <span>In the print window you can also save it as a PDF.</span>
      </div>
      <div>
        <Button size="compact" onClick={onPrint}>
          Print
        </Button>
      </div>
    </Frame>
  );
}
