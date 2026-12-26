import { useStyletron } from 'baseui';

import { INK, Segments } from '../parts';
import { focusRing, LINK, NARROW } from './styles';
import { IS_IN, isFiltered } from './find';

import type { Order, Search, Situation } from './find';
import type { Pipeline } from '../types';
import type { ReactNode } from 'react';

const SITUATIONS: { id: Situation; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'failed', label: 'Failed' },
  { id: 'person', label: 'Needs a person' },
];

const ORDERS: { id: Order; label: string }[] = [
  { id: 'person', label: 'Needs a person first' },
  { id: 'last', label: 'Latest run first' },
  { id: 'next', label: 'Next run first' },
  { id: 'name', label: 'By name' },
  { id: 'project', label: 'By project' },
];

const ARROW =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none' stroke='%233D5C65' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2 4l4 4 4-4'/%3E%3C/svg%3E\")";

const CONTROL = {
  height: '44px',
  boxSizing: 'border-box',
  border: '1px solid #A9C6CE',
  borderRadius: '12px',
  backgroundColor: '#FFFFFF',
  color: INK.strong,
  fontFamily: 'inherit',
  fontSize: '15px',
  ':focus-visible': focusRing,
} as const;

/** Search, filters, order and view. `candidates` match everything but the situation. */
export function Toolbar(props: {
  search: Search;
  onChange: (change: Partial<Search>) => void;
  all: Pipeline[];
  candidates: Pipeline[];
  shown: number;
}) {
  const [css] = useStyletron();
  const { search, onChange } = props;
  const projects = [...new Map(props.all.map((p) => [p.project, p.project_name]))];
  return (
    <div role="search" aria-label="Find pipelines">
      <div
        className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' })}
      >
        <Finder value={search.words} onChange={(words) => onChange({ words })} />
        <Segments
          label="State"
          value={search.situation}
          onChange={(situation) => onChange({ situation })}
          options={SITUATIONS.map(({ id, label }) => ({
            id,
            label: (
              <>
                {label}{' '}
                <span className={css({ marginLeft: '2px', fontWeight: 500, color: INK.soft })}>
                  {props.candidates.filter(IS_IN[id]).length}
                </span>
              </>
            ),
          }))}
        />
        <Choice
          label="Project"
          width={176}
          value={search.project}
          onChange={(project) => onChange({ project })}
        >
          <option value="">All projects</option>
          {projects.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </Choice>
        <Choice
          label="On or paused"
          width={156}
          value={search.wanted}
          onChange={(wanted) => onChange({ wanted })}
        >
          <option value="">On and paused</option>
          <option value="on">On</option>
          <option value="pausing">Pausing</option>
          <option value="paused">Paused</option>
        </Choice>
        <span className={css({ flex: '1 1 0', [NARROW]: { display: 'none' } })} />
        <Choice
          label="Order"
          width={200}
          value={search.order}
          // The options come from ORDERS.
          onChange={(order) => onChange({ order: order as Order, isReversed: false })}
        >
          {ORDERS.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Choice>
        <Segments
          label="View"
          value={search.view}
          onChange={(view) => onChange({ view })}
          options={[
            { id: 'cards', label: 'Cards' },
            { id: 'table', label: 'Table' },
          ]}
        />
      </div>
      <div role="status" className={css({ fontSize: '15px', lineHeight: '22px', fontWeight: 600 })}>
        {isFiltered(search) && (
          <div className={css({ paddingTop: '10px', display: 'flex', gap: '12px' })}>
            {props.shown} of {props.all.length} pipelines
            <button
              type="button"
              onClick={() => onChange({ words: '', situation: 'all', project: '', wanted: '' })}
              className={css({
                ...LINK,
                padding: 0,
                border: 0,
                backgroundColor: 'transparent',
                fontFamily: 'inherit',
                fontSize: '15px',
                cursor: 'pointer',
              })}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Finder({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [css] = useStyletron();
  return (
    <span
      className={css({
        position: 'relative',
        flex: '0 1 220px',
        minWidth: '180px',
        [NARROW]: { flex: '1 1 100%' },
      })}
    >
      <svg
        aria-hidden
        width="18"
        height="18"
        viewBox="0 0 20 20"
        fill="none"
        stroke={INK.soft}
        strokeWidth="1.8"
        strokeLinecap="round"
        className={css({ position: 'absolute', left: '12px', top: '13px', pointerEvents: 'none' })}
      >
        <path d="M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12ZM13.5 13.5L17 17" />
      </svg>
      <input
        type="search"
        aria-label="Search pipelines"
        placeholder="Search pipelines"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className={css({ ...CONTROL, width: '100%', paddingLeft: '38px', paddingRight: '10px' })}
      />
    </span>
  );
}

function Choice(props: {
  label: string;
  width: number;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const [css] = useStyletron();
  return (
    <select
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.currentTarget.value)}
      className={css({
        ...CONTROL,
        width: `${props.width}px`,
        paddingLeft: '10px',
        paddingRight: '32px',
        appearance: 'none',
        textOverflow: 'ellipsis',
        cursor: 'pointer',
        backgroundImage: ARROW,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 12px center',
        [NARROW]: { flex: '1 1 40%', minWidth: 0 },
      })}
    >
      {props.children}
    </select>
  );
}
