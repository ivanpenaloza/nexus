import { useEffect, useMemo, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import { Problem } from '../../components/layout';
import { INPUT, PlainButton } from '../control/ui';
import { plural } from '../control/words';
import { useBlockLog } from '../hooks';
import { MONO } from '../parts';
import { clockWithSeconds } from '../time';
import { filterLines, findLines, saveText, splitAt, textOf } from './log-lines';

import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import type { LogLine } from '../types';
import type { Level, Numbered } from './log-lines';

const DARK = '#001E27';
const PALE = '#CFE3E8';
const LEVEL_COLORS = { INFO: '#8FD3C0', WARN: '#F2C14E', ERROR: '#FF9DB6' };

type Props = {
  project: string;
  pipeline: string;
  run: number;
  block: string;
  attempt: number;
  zone: string;
  isGoing: boolean;
};

/** What the block said, line by line. While it runs, the newest line stays in sight. */
export function LogTab(props: Props) {
  const [css] = useStyletron();
  const [level, setLevel] = useState<Level>('all');
  const [words, setWords] = useState('');
  const [hit, setHit] = useState(0);
  const [isWrapped, setIsWrapped] = useState(true);
  const [withAirflow, setWithAirflow] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { project, pipeline, run, block, attempt, zone, isGoing } = props;
  const log = useBlockLog(project, pipeline, run, block, attempt, withAirflow);

  const all = log.data?.lines;
  const lines = useMemo(() => filterLines(all ?? [], level), [all, level]);
  const found = useMemo(() => findLines(lines, words), [lines, words]);
  const current = found.length ? found[((hit % found.length) + found.length) % found.length] : -1;
  const firstError = lines.find((line) => line.level === 'ERROR')?.number;
  const isFollowing = log.data?.is_finished === false;

  const goTo = (number: number | undefined) =>
    scrollTo(box, box.current?.querySelector<HTMLElement>(`[data-line="${number}"]`));

  // Opens at the first error, or at the newest line while more can come.
  useEffect(() => {
    if (isFollowing) box.current?.scrollTo?.({ top: box.current.scrollHeight });
  }, [isFollowing, lines.length]);
  useEffect(() => {
    if (!isFollowing && firstError !== undefined) goTo(firstError);
  }, [isFollowing, firstError, block, run, attempt]);
  useEffect(() => {
    if (current >= 0) goTo(current);
  }, [current]);

  if (!attempt) {
    return (
      <LogBox box={box}>
        <Quiet>
          {isGoing
            ? 'The log arrives when the block starts.'
            : 'There is no log, because this block never started.'}
        </Quiet>
      </LogBox>
    );
  }
  const search = (text: string) => {
    setWords(text);
    setHit(0);
  };
  const handleSearchKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter') setHit(hit + (event.shiftKey ? -1 : 1));
  };
  return (
    <>
      <div
        className={css({ display: 'flex', flexWrap: 'wrap', gap: '10px', padding: '12px 20px' })}
      >
        <select
          aria-label="Lines to show"
          value={level}
          onChange={(event) => setLevel(event.target.value as Level)}
          className={css({ ...INPUT, flex: '0 1 200px' })}
        >
          <option value="all">All levels</option>
          <option value="warn">Warnings and errors</option>
          <option value="error">Errors only</option>
        </select>
        <input
          type="search"
          aria-label="Search this log"
          placeholder="Search this log"
          value={words}
          onChange={(event) => search(event.target.value)}
          onKeyDown={handleSearchKey}
          className={css({ ...INPUT, flex: '1 1 200px' })}
        />
        {words.trim() && (
          <span className={css({ display: 'flex', alignItems: 'center', gap: '8px' })}>
            <span role="status" className={css({ fontSize: '14px', whiteSpace: 'nowrap' })}>
              {found.length ? `${found.indexOf(current) + 1} of ${found.length}` : 'Not found'}
            </span>
            <PlainButton disabled={!found.length} onClick={() => setHit(hit - 1)}>
              Before
            </PlainButton>
            <PlainButton disabled={!found.length} onClick={() => setHit(hit + 1)}>
              Next
            </PlainButton>
          </span>
        )}
        <PlainButton
          disabled={!all?.length}
          onClick={() =>
            saveText(`${pipeline}-run-${run}-${block}-try-${attempt}.log`, textOf(all ?? [], zone))
          }
        >
          Download
        </PlainButton>
      </div>
      {log.error ? (
        <div className={css({ padding: '0 20px 16px' })}>
          <Problem error={log.error} />
        </div>
      ) : (
        <LogBox box={box} label={`Log of try ${attempt}`}>
          {log.data && lines.length === 0 && (
            <Quiet>
              {all?.length
                ? 'No line has this level.'
                : isFollowing
                  ? 'Waiting for the first lines.'
                  : 'This log has no lines.'}
            </Quiet>
          )}
          {lines.map((line) => (
            <Line
              key={line.number}
              line={line}
              zone={zone}
              words={words}
              isWrapped={isWrapped}
              isCurrent={line.number === current}
            />
          ))}
        </LogBox>
      )}
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '4px 22px',
          padding: '8px 20px',
          backgroundColor: DARK,
          color: PALE,
          borderTop: '1px solid #0C3A46',
          fontSize: '14px',
        })}
      >
        <Check label="Wrap long lines" isOn={isWrapped} onChange={setIsWrapped} />
        <Check label="Show Airflow’s own lines" isOn={withAirflow} onChange={setWithAirflow} />
        {firstError !== undefined && (
          <button
            type="button"
            onClick={() => goTo(firstError)}
            className={css({
              minHeight: '32px',
              padding: '0 4px',
              border: 0,
              backgroundColor: 'transparent',
              color: '#A0D6E2',
              fontFamily: 'inherit',
              fontSize: '14px',
              textDecoration: 'underline',
              cursor: 'pointer',
              ':focus-visible': { outline: '3px solid #A0D6E2' },
            })}
          >
            Go to the first error
          </button>
        )}
        <span className={css({ marginLeft: 'auto' })}>
          {isFollowing ? 'New lines every few seconds' : log.data && plural(lines.length, 'line')}
        </span>
      </div>
    </>
  );
}

/** Scrolls inside the log only, never the page. */
function scrollTo(box: RefObject<HTMLDivElement>, line: HTMLElement | null | undefined) {
  if (box.current && line)
    box.current.scrollTop = line.offsetTop - box.current.offsetTop - box.current.clientHeight / 2;
}

function LogBox(props: { box: RefObject<HTMLDivElement>; label?: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      ref={props.box}
      role="region"
      aria-label={props.label ?? 'Log'}
      tabIndex={0}
      className={css({
        boxSizing: 'border-box',
        minHeight: props.label ? '270px' : '96px',
        maxHeight: '420px',
        overflow: 'auto',
        padding: '12px 0',
        backgroundColor: DARK,
        color: PALE,
        fontFamily: MONO,
        fontSize: '13px',
        lineHeight: '22px',
        ':focus-visible': { outline: '3px solid #A0D6E2', outlineOffset: '-3px' },
      })}
    >
      {props.children}
    </div>
  );
}

const Quiet = ({ children }: { children: string }) => (
  <p style={{ margin: 0, padding: '6px 20px', fontFamily: 'inherit', fontSize: 14 }}>{children}</p>
);

function Line(props: {
  line: Numbered;
  zone: string;
  words: string;
  isWrapped: boolean;
  isCurrent: boolean;
}) {
  const [css] = useStyletron();
  const { line } = props;
  const isError = line.level === 'ERROR';
  const quiet = isError ? '#F0B9C9' : '#9DBAC2';
  return (
    <div
      data-line={line.number}
      className={css({
        display: 'grid',
        gridTemplateColumns: '32px 66px 46px minmax(0, 1fr)',
        gap: '14px',
        // Without wrapping, the colour of the row reaches the end of a long line.
        width: props.isWrapped ? 'auto' : 'max-content',
        minWidth: '100%',
        boxSizing: 'border-box',
        padding: '0 20px',
        backgroundColor: isError ? '#4A0A22' : 'transparent',
        color: isError ? '#FFE3EB' : line.from === 'engine' ? '#9DBAC2' : PALE,
        outline: props.isCurrent ? '1px solid #F2C14E' : 'none',
        '@media (max-width: 760px)': {
          gridTemplateColumns: '66px 46px minmax(0, 1fr)',
          gap: '10px',
          padding: '0 14px',
        },
      })}
    >
      <span
        aria-hidden
        className={css({
          textAlign: 'right',
          color: isError ? quiet : '#7FA0A9',
          '@media (max-width: 760px)': { display: 'none' },
        })}
      >
        {line.number}
      </span>
      <span style={{ color: quiet }}>{timeOf(line, props.zone)}</span>
      <span style={{ color: LEVEL_COLORS[line.level] }}>{line.level}</span>
      <span
        style={{
          whiteSpace: props.isWrapped ? 'pre-wrap' : 'pre',
          overflowWrap: props.isWrapped ? 'anywhere' : 'normal',
        }}
      >
        {splitAt(line.text, props.words).map((part, i) =>
          part.isFound ? (
            <mark key={i} style={{ backgroundColor: '#F2C14E', color: '#0B2A33' }}>
              {part.text}
            </mark>
          ) : (
            part.text
          )
        )}
      </span>
    </div>
  );
}

function Check(props: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 32 }}>
      <input
        type="checkbox"
        checked={props.isOn}
        onChange={(event) => props.onChange(event.target.checked)}
        style={{ width: 18, height: 18, margin: 0, accentColor: '#A0D6E2' }}
      />
      {props.label}
    </label>
  );
}

const timeOf = (line: LogLine, zone: string) => (line.at ? clockWithSeconds(line.at, zone) : '');
