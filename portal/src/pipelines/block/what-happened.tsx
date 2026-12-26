import { useStyletron } from 'baseui';

import { TextLink } from '../../components/text-link';
import { INK, MONO } from '../parts';
import { TextButton } from '../control/ui';
import { answerOf } from './answer';

import type { About } from './answer';

type Props = About & { onSeeSetting: () => void };

/** What happened to the block, in one sentence, a reason and a drawing. */
export function WhatHappened(props: Props) {
  const [css] = useStyletron();
  const { detail, data } = props;
  const { head, more, drawing } = answerOf(props);
  const { problem } = data;
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        gap: '18px 40px',
        padding: '22px 24px 18px',
        '@media (max-width: 760px)': { padding: '18px 16px 14px' },
      })}
    >
      <div className={css({ flex: '1 1 300px', minWidth: 0 })}>
        <h2
          className={css({
            margin: 0,
            fontSize: '22px',
            lineHeight: '29px',
            fontWeight: 700,
            overflowWrap: 'anywhere',
            color: INK.strong,
          })}
        >
          {head}
        </h2>
        <p
          className={css({
            margin: '10px 0 0',
            fontSize: '15px',
            lineHeight: '23px',
            color: INK.soft,
          })}
        >
          {more}
        </p>
        {problem?.setting && (
          <div className={css({ margin: '6px 0 0 -8px' })}>
            <TextButton onClick={props.onSeeSetting}>See this limit</TextButton>
          </div>
        )}
        {problem?.detail && <Behind text={problem.detail} />}
        {data.evaluation !== null && (
          <p className={css({ margin: '10px 0 0', fontSize: '15px' })}>
            <TextLink to={`/p/${detail.project}/evaluations/${data.evaluation}`}>
              Open the evaluation
            </TextLink>
          </p>
        )}
      </div>
      {drawing && <div className={css({ flex: '1 1 300px', minWidth: 0 })}>{drawing}</div>}
    </div>
  );
}

/** The lines of code behind an error, for those who can read them. */
function Behind({ text }: { text: string }) {
  return (
    <details style={{ marginTop: 10, fontSize: 14 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Show the code behind it</summary>
      <pre
        style={{
          maxHeight: 260,
          overflow: 'auto',
          margin: '8px 0 0',
          padding: 12,
          borderRadius: 12,
          backgroundColor: '#EDF2F4',
          fontFamily: MONO,
          fontSize: 13,
          lineHeight: '19px',
        }}
      >
        {text}
      </pre>
    </details>
  );
}
