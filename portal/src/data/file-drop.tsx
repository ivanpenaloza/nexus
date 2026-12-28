import { useId, useState } from 'react';
import { useStyletron } from 'baseui';

import { INK } from '../pipelines/parts';
import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { sizeWords } from './words';

import type { DragEvent } from 'react';

/** One file, dropped here or chosen. While it is busy, no other can take its place. */
export function FileDrop(props: {
  label: string;
  file: File | undefined;
  isBusy: boolean;
  onFile: (file: File) => void;
}) {
  const [css] = useStyletron();
  const id = useId();
  const [isOver, setIsOver] = useState(false);
  const { file, isBusy, onFile } = props;
  const take = (chosen: File | undefined) => chosen && !isBusy && onFile(chosen);
  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsOver(false);
    take(event.dataTransfer.files[0]);
  };
  return (
    <div>
      <div
        data-testid="drop"
        onDragOver={(event) => {
          event.preventDefault();
          setIsOver(true);
        }}
        onDragLeave={() => setIsOver(false)}
        onDrop={handleDrop}
        className={css({
          padding: '26px 20px',
          border: `2px dashed ${isOver ? NEXUS_PALETTE.teal600 : '#A9C6CE'}`,
          borderRadius: '16px',
          backgroundColor: isOver ? NEXUS_PALETTE.teal50 : '#FAFCFD',
          textAlign: 'center',
          fontSize: '15px',
          lineHeight: '22px',
          color: INK.soft,
          ':focus-within': { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '2px' },
        })}
      >
        <input
          id={id}
          type="file"
          accept=".csv,.parquet"
          disabled={isBusy}
          onChange={(event) => {
            take(event.target.files?.[0]);
            event.target.value = ''; // the same file can be chosen again after correcting it
          }}
          className={css({ position: 'absolute', opacity: 0, width: '1px', height: '1px' })}
        />
        <strong className={css({ display: 'block', color: INK.strong, overflowWrap: 'anywhere' })}>
          {file ? `${file.name}, ${sizeWords(file.size)}` : 'Drop the file here'}
        </strong>
        {!isBusy && (
          <label
            htmlFor={id}
            className={css({
              fontWeight: 600,
              color: NEXUS_PALETTE.teal600,
              textDecoration: 'underline',
              textUnderlineOffset: '3px',
              cursor: 'pointer',
            })}
          >
            {file ? 'Choose another file' : 'or choose it'}
            <span className={css({ position: 'absolute', left: '-10000px' })}> {props.label}</span>
          </label>
        )}
      </div>
      <p
        className={css({
          margin: '8px 0 0',
          fontSize: '13px',
          lineHeight: '18px',
          color: INK.soft,
        })}
      >
        A .csv or .parquet file of up to 200 MB. It stays inside Nexus.
      </p>
    </div>
  );
}

/** A line that moves while something is going, for as long as nobody knows. */
export function Busy({ children }: { children: string }) {
  const [css] = useStyletron();
  return (
    <span role="status" className={css({ display: 'block', paddingTop: '8px' })}>
      {children}
      <span
        aria-hidden
        className={css({
          display: 'block',
          height: '4px',
          maxWidth: '260px',
          margin: '10px auto 0',
          borderRadius: '2px',
          backgroundColor: NEXUS_PALETTE.teal100,
          backgroundImage: `linear-gradient(90deg, transparent, ${NEXUS_PALETTE.teal600}, transparent)`,
          backgroundSize: '40% 100%',
          backgroundRepeat: 'no-repeat',
          animationDuration: '1.4s',
          animationIterationCount: 'infinite',
          animationTimingFunction: 'linear',
          animationName: {
            from: { backgroundPosition: '-70% 0' },
            to: { backgroundPosition: '170% 0' },
          } as unknown as string,
        })}
      />
    </span>
  );
}
