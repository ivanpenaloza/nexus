import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { FLOWS } from './motion';

import type { AgentKind, AgentStep } from './types';

type State = 'waiting' | AgentStep['state'];

const SPECIALISTS: { agent: AgentKind; name: string }[] = [
  { agent: 'models', name: 'Models' },
  { agent: 'training', name: 'Training' },
  { agent: 'pipelines', name: 'Pipelines' },
];

const LOOK: Record<State, { fill: string; edge: string; text: string; line: string }> = {
  waiting: { fill: '#fff', edge: '#C9D8DD', text: '#56707A', line: '#DAE4E8' },
  working: { fill: '#E6F0FA', edge: '#0B5CAD', text: '#0A4C90', line: '#0B5CAD' },
  done: { fill: '#00707F', edge: '#00707F', text: '#fff', line: '#00707F' },
  failed: { fill: '#FEF6F8', edge: '#B3003F', text: '#8A0031', line: '#E3A9B9' },
};
const WORDS: Record<State, string> = {
  waiting: 'waiting',
  working: 'working',
  done: 'done',
  failed: 'could not finish',
};

const HEIGHT = 36;
const FIRST = { x: 1, width: 112 };
const MIDDLE = { x: 154, width: 92 };
const LAST = { x: 288, width: 83 };
const ROWS = [0, 48, 96];
const CENTRE = ROWS[1] + HEIGHT / 2 + 1;

/** Several agents of one kind are one box: it works while any of them does. */
function stateOf(steps: AgentStep[], agent: AgentKind): State {
  const states = steps.filter((step) => step.agent === agent).map((step) => step.state);
  if (!states.length) return 'waiting';
  if (states.includes('working')) return 'working';
  return states.includes('done') ? 'done' : 'failed';
}

/** Who works on an answer now: the orchestrator, the specialists it asks, and the answer. */
export function AgentsGraph({ steps, answer }: { steps: AgentStep[]; answer: State }) {
  const first = stateOf(steps, 'orchestrator');
  const specialists = SPECIALISTS.map((one) => ({ ...one, state: stateOf(steps, one.agent) }));
  const isAlone = specialists.every(({ state }) => state === 'waiting');
  const words = [
    `Orchestrator ${WORDS[first]}`,
    ...specialists
      .filter(({ state }) => state !== 'waiting')
      .map(({ name, state }) => `${name} ${WORDS[state]}`),
    `Answer ${WORDS[answer]}`,
  ];
  return (
    <svg
      viewBox="0 0 372 144"
      role="img"
      aria-label={`${words.join(', ')}.`}
      style={{ display: 'block', width: '100%', maxWidth: '440px', margin: '0 auto' }}
    >
      {specialists.map(({ agent, state }, row) => {
        const y = ROWS[row] + HEIGHT / 2 + 1;
        const from = FIRST.x + FIRST.width;
        const to = MIDDLE.x + MIDDLE.width;
        return (
          <g key={agent}>
            <Line path={curve(from, CENTRE, MIDDLE.x, y)} state={state} />
            <Line
              path={curve(to, y, LAST.x, CENTRE)}
              state={state === 'working' ? 'waiting' : state}
            />
          </g>
        );
      })}
      {/* Nobody else was needed: the orchestrator writes the answer itself. */}
      {isAlone && answer !== 'waiting' && (
        <Line
          path={`M57 ${CENTRE + HEIGHT / 2}V134Q57 141 64 141H322Q329 141 329 134V${
            CENTRE + HEIGHT / 2
          }`}
          state={answer}
        />
      )}
      <Box {...FIRST} y={ROWS[1] + 1} name="Orchestrator" state={first} />
      {specialists.map(({ agent, name, state }, row) => (
        <Box key={agent} {...MIDDLE} y={ROWS[row] + 1} name={name} state={state} />
      ))}
      <Box {...LAST} y={ROWS[1] + 1} name="Answer" state={answer} />
    </svg>
  );
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const middle = (x1 + x2) / 2;
  return `M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`;
}

function Line({ path, state }: { path: string; state: State }) {
  const [css] = useStyletron();
  return (
    <path
      d={path}
      fill="none"
      stroke={LOOK[state].line}
      strokeWidth={state === 'waiting' ? 1.5 : 2.5}
      className={state === 'working' ? css(FLOWS) : undefined}
    />
  );
}

function Box(props: { x: number; y: number; width: number; name: string; state: State }) {
  const [css] = useStyletron();
  const { x, y, width, name, state } = props;
  const look = LOOK[state];
  return (
    <g data-state={state}>
      <rect
        x={x}
        y={y}
        width={width}
        height={HEIGHT}
        rx={9}
        fill={look.fill}
        stroke={look.edge}
        strokeWidth={2}
        className={css({ transition: 'fill .2s' })}
      />
      <text
        x={x + width / 2}
        y={y + HEIGHT / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fill={look.text}
        fontSize={14.5}
        fontWeight={600}
      >
        {name}
      </text>
    </g>
  );
}

/** What each agent is reading now, or what it read once the answer is ready. */
export function AgentsList({ steps, isOver }: { steps: AgentStep[]; isOver: boolean }) {
  const [css, theme] = useStyletron();
  return (
    <ul
      className={css({
        margin: 0,
        padding: 0,
        listStyle: 'none',
        display: 'grid',
        gap: '6px',
        fontSize: '14px',
      })}
    >
      {steps.map((step) => (
        <li key={step.id} className={css({ display: 'flex', gap: '8px', alignItems: 'baseline' })}>
          <span
            aria-hidden="true"
            className={css({
              flex: 'none',
              width: '9px',
              height: '9px',
              borderRadius: '50%',
              backgroundColor: LOOK[step.state].edge,
            })}
          />
          <span className={css({ color: theme.colors.contentSecondary, overflowWrap: 'anywhere' })}>
            <b className={css({ color: NEXUS_PALETTE.teal800, fontWeight: 600 })}>{step.title}</b>{' '}
            {isOver || step.state !== 'working' ? whatItDid(step) : step.doing || 'Working'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function whatItDid({ state, did, seconds }: AgentStep): string {
  if (state === 'failed') return 'Could not finish';
  const time = `${seconds.toFixed(1)} s`;
  return did.length ? `${did.join('. ')}. ${time}` : `Wrote the answer. ${time}`;
}

/** How long the question took, from the first agent to the last. */
export function agentsInWords(steps: AgentStep[]): string {
  const seconds = Math.max(...steps.map((step) => step.started + step.seconds));
  return `${steps.length} ${steps.length === 1 ? 'agent' : 'agents'} worked for ${seconds.toFixed(1)} s`;
}
