import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link } from 'react-router-dom';

import { useEnvironment } from '../../api/hooks';
import { Mark } from '../marks';
import { Card, LINE, MONO } from '../parts';
import { Disclosure } from './disclosure';
import { messageOf } from './faults';
import { LINK, TITLE } from './styles';

import type { MarkName } from '../marks';
import type { Engine } from '../types';
import type { Fault } from './faults';
import type { StyleObject } from 'styletron-react';

const TERMINAL: StyleObject = {
  margin: 0,
  padding: '12px 16px',
  borderRadius: '12px',
  backgroundColor: '#001E27',
  color: '#CFE3E8',
  fontFamily: MONO,
  fontSize: '13px',
  lineHeight: '21px',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
};

/** What is wrong, what still works, and what the person who runs the server can do. */
export function FaultCard({ fault, engine }: { fault: Fault; engine: Engine }) {
  const [css] = useStyletron();
  const [isOpen, setIsOpen] = useState(false);
  const isLocal = useEnvironment() === 'local';
  const command = isLocal && fault.service ? `docker compose restart ${fault.service}` : null;
  const text: StyleObject = { margin: 0, fontSize: '15px', lineHeight: '23px' };
  return (
    <Card label={fault.title}>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '24px 40px',
          padding: '20px 24px 22px',
        })}
      >
        <div
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: '12px',
            flex: '1.5 1 300px',
            minWidth: 0,
          })}
        >
          <h2 className={css({ ...TITLE, display: 'flex', alignItems: 'center', gap: '10px' })}>
            <Mark name="failed" size={20} />
            {fault.title}
          </h2>
          <p className={css(text)}>{fault.text}</p>
          <CopyButton isMain label="Copy a message" text={messageOf(fault, engine, command)} />
          {fault.errors?.map((error) => (
            <div key={error.name} className={css({ width: '100%' })}>
              <Link to={error.link} className={css({ ...LINK, fontSize: '14px' })}>
                {error.name}
              </Link>
              <pre className={css({ ...TERMINAL, marginTop: '6px' })}>{error.text}</pre>
            </div>
          ))}
          <div
            className={css({
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: '12px',
              width: '100%',
              paddingTop: '10px',
              borderTop: `1px solid ${LINE}`,
            })}
          >
            <Disclosure isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)}>
              For the person who runs the server
            </Disclosure>
            {isOpen && (
              <>
                <p className={css({ ...text, fontSize: '14px' })}>{fault.repair}</p>
                {command && (
                  <>
                    <pre className={css(TERMINAL)}>{command}</pre>
                    <CopyButton label="Copy the command" text={command} />
                  </>
                )}
              </>
            )}
          </div>
        </div>
        <Points title="Still works" mark="finished" points={fault.works} />
        <Points title="Does not work" mark="failed" points={fault.stops} />
      </div>
    </Card>
  );
}

function Points(props: { title: string; mark: MarkName; points: string[] }) {
  const [css] = useStyletron();
  return (
    <div className={css({ flex: '1 1 260px', minWidth: 0 })}>
      <h3 className={css({ margin: '2px 0 12px', fontSize: '15px', lineHeight: '20px' })}>
        {props.title}
      </h3>
      <ul className={css({ listStyle: 'none', margin: 0, padding: 0 })}>
        {props.points.map((point) => (
          <li
            key={point}
            className={css({
              display: 'flex',
              gap: '9px',
              paddingBottom: '9px',
              fontSize: '15px',
              lineHeight: '21px',
            })}
          >
            <span className={css({ paddingTop: '3px' })}>
              <Mark name={props.mark} />
            </span>
            {point}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CopyButton(props: { label: string; text: string; isMain?: boolean }) {
  const [word, setWord] = useState<string>();
  const handleClick = async () => {
    try {
      await navigator.clipboard.writeText(props.text);
      setWord('Copied');
    } catch {
      setWord('This browser does not allow it');
    }
    setTimeout(() => setWord(undefined), 2000);
  };
  return (
    <Button size="compact" kind={props.isMain ? 'primary' : 'secondary'} onClick={handleClick}>
      <span aria-live="polite">{word ?? props.label}</span>
    </Button>
  );
}
