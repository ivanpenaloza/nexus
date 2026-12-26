import { useState } from 'react';
import { useStyletron } from 'baseui';

import { MONO } from '../parts';
import { ActionButton, Chips, FOCUS, Note, PADDING } from './ui';

import type { PipelineDetail } from '../types';

export type CodeFile = { name: string; content: string };
type Token = { text: string; colour: string };

const COLOURS = { plain: '#CFE3E8', quiet: '#8FAEB6', text: '#F2D08A', word: '#8FD3C0' };
const TOKENS =
  /(#.*$)|("""|'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(from|import|def|return|if|elif|else|for|in|not|and|or|is|with|as|raise|try|except|lambda|None|True|False|true|false|null|\d+(?:\.\d+)?)\b/g;

/** Colours comments, texts and the words of the language; a long text over lines stays plain. */
export function tokensOf(line: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  for (const match of line.matchAll(TOKENS)) {
    if (match.index > at) tokens.push({ text: line.slice(at, match.index), colour: COLOURS.plain });
    const colour = match[1] ? COLOURS.quiet : match[2] ? COLOURS.text : COLOURS.word;
    tokens.push({ text: match[0], colour });
    at = match.index + match[0].length;
  }
  if (at < line.length) tokens.push({ text: line.slice(at), colour: COLOURS.plain });
  return tokens;
}

/** The files Airflow reads, and the Python that each block runs. */
export function CodeTab({ pipeline }: { pipeline: PipelineDetail }) {
  const files = pipeline.files.map((file) => ({ ...file, id: `file ${file.name}` }));
  const blocks = pipeline.blocks.map((block) => ({
    id: `block ${block.id}`,
    name: block.title,
    content: block.code,
  }));
  const [chosen, setChosen] = useState('');
  const [css] = useStyletron();
  const all = [...files, ...blocks];
  const file = all.find((one) => one.id === chosen) ?? all[0];
  if (!file) return <Note>There is no code to show.</Note>;
  const groups = [
    { label: 'Files that Airflow reads', items: files },
    { label: 'Python of each block', items: blocks },
  ].filter((group) => group.items.length > 0);
  return (
    <>
      {groups.map((group) => (
        <div key={group.label} className={css({ padding: `12px ${PADDING}px 0` })}>
          <div className={css({ fontSize: '13px', fontWeight: 600, paddingBottom: '6px' })}>
            {group.label}
          </div>
          <Chips
            label={group.label}
            value={file.id}
            options={group.items.map(({ id, name }) => ({ id, label: name }))}
            onChange={setChosen}
          />
        </div>
      ))}
      <CodeView file={file} />
      {files.includes(file as (typeof files)[number]) && (
        <Note>Nexus writes these files. A change of the pipeline writes a new pair.</Note>
      )}
    </>
  );
}

export function CodeView({ file }: { file: CodeFile }) {
  const [css] = useStyletron();
  const [copied, setCopied] = useState<{ content: string; word: string }>();
  const copy = () => {
    const say = (word: string) => setCopied({ content: file.content, word });
    if (!navigator.clipboard) return say('Could not copy');
    navigator.clipboard.writeText(file.content).then(
      () => say('Copied'),
      () => say('Could not copy')
    );
  };
  return (
    <>
      <div
        className={css({
          display: 'flex',
          justifyContent: 'flex-end',
          padding: `10px ${PADDING}px`,
        })}
      >
        <ActionButton isSmall onClick={copy}>
          {copied?.content === file.content ? copied.word : 'Copy'}
        </ActionButton>
      </div>
      <pre
        tabIndex={0}
        aria-label={file.name}
        className={css({
          margin: 0,
          padding: '10px 0',
          overflowX: 'auto',
          backgroundColor: '#001E27',
          fontFamily: MONO,
          fontSize: '13px',
          lineHeight: '21px',
          ':focus-visible': { ...FOCUS, outlineOffset: '-3px' },
        })}
      >
        {file.content
          .replace(/\n$/, '')
          .split('\n')
          .map((line, index) => (
            <div
              key={index}
              className={css({
                display: 'grid',
                gridTemplateColumns: '34px max-content',
                gap: '14px',
                paddingRight: '16px',
              })}
            >
              <span aria-hidden className={css({ color: '#7FA0A9', textAlign: 'right' })}>
                {index + 1}
              </span>
              <span>
                {tokensOf(line).map((token, i) => (
                  <span key={i} style={{ color: token.colour }}>
                    {token.text}
                  </span>
                ))}{' '}
              </span>
            </div>
          ))}
      </pre>
    </>
  );
}
