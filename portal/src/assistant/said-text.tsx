import { Fragment } from 'react';
import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

type Block = { kind: 'text' | 'dots' | 'numbers'; lines: string[]; from?: number };

/**
 * What the assistant wrote: paragraphs, lists and bold words. Nothing else is drawn, and an
 * address stays plain text, because only Nexus says which screens can be opened.
 */
export function SaidText({ text }: { text: string }) {
  const [css] = useStyletron();
  const list = css({ margin: 0, paddingLeft: '22px', display: 'grid', gap: '4px' });
  return (
    <div
      className={css({
        display: 'grid',
        gap: '10px',
        fontSize: '16px',
        lineHeight: 1.45,
        overflowWrap: 'anywhere',
      })}
    >
      {blocksOf(text).map(({ kind, lines, from }, index) => {
        const items = lines.map((line, i) => <li key={i}>{withBold(line)}</li>);
        if (kind === 'dots') {
          return (
            <ul key={index} className={list}>
              {items}
            </ul>
          );
        }
        if (kind === 'numbers') {
          return (
            <ol key={index} start={from} className={list}>
              {items}
            </ol>
          );
        }
        return (
          <p key={index} className={css({ margin: 0 })}>
            {lines.map((line, i) => (
              <Fragment key={i}>
                {i > 0 && <br />}
                {withBold(line)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let isNew = true;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      isNew = true;
      continue;
    }
    const dot = /^[-*•]\s+(.*)$/.exec(line);
    const number = /^(\d+)[.)]\s+(.*)$/.exec(line);
    const kind = dot ? 'dots' : number ? 'numbers' : 'text';
    const words = dot?.[1] ?? number?.[2] ?? line.replace(/^#{1,6}\s+/, '');
    const last = blocks.at(-1);
    if (last?.kind === kind && (!isNew || kind !== 'text')) last.lines.push(words);
    else blocks.push({ kind, lines: [words], from: number ? Number(number[1]) : undefined });
    isNew = false;
  }
  return blocks;
}

function withBold(line: string): ReactNode[] {
  return line
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((part, index) => {
      if (/^\*\*.+\*\*$/.test(part)) return <strong key={index}>{part.slice(2, -2)}</strong>;
      return /^`.+`$/.test(part) ? part.slice(1, -1) : part;
    });
}
