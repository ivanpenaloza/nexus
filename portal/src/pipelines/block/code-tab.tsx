import { MONO } from '../parts';
import { Copy } from './details-tab';
import { Pad } from './pad';

/** The Python of the block. */
export function CodeTab({ name, code }: { name: string; code: string }) {
  return (
    <Pad note={`The Python of ${name}, as this version of the pipeline runs it.`}>
      <div>
        <pre
          tabIndex={0}
          aria-label={`Code of ${name}`}
          style={{
            maxHeight: 460,
            overflow: 'auto',
            margin: 0,
            padding: '14px 16px',
            borderRadius: 14,
            backgroundColor: '#001E27',
            color: '#CFE3E8',
            fontFamily: MONO,
            fontSize: 13,
            lineHeight: '20px',
          }}
        >
          {code}
        </pre>
        <span style={{ display: 'block', margin: '6px 0 0 -8px' }}>
          <Copy name="the code" text={code} />
        </span>
      </div>
    </Pad>
  );
}
