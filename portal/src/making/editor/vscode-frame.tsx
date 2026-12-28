import { useCallback, useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { ApiError } from '../../api/client';
import { Loading, Problem } from '../../components/layout';
import { useFilesState, useOpenVsCode } from '../hooks';
import { STACKED } from './full-page';
import { useKeepKeyboard } from './keep-keyboard';

import type { Unsaved } from '../types';

const FRAME = 'nexus-vscode';
const SLOW_MS = 25_000;
/** This Nexus has no VS Code, or it is not on. Any other problem would also stop the other editor. */
const OFF = [404, 503];
/** While its server starts again, there is no answer, or this one. */
const STARTING = [0, 503];
const RETURN_MS = 60_000;
const AGAIN_MS = 1000;
/** The limits of the API. Nexus never takes what is larger. */
const MOST_FILES = 20;
const MOST_TEXT = 200_000;

/** The complete VS Code, with the files of a model. What is saved there is saved in Nexus. */
export function VsCodeFrame(props: {
  project: string;
  model: string;
  /** It is not on. */
  onOff: () => void;
  /** The person does not want to wait for it. */
  onSimple: () => void;
}) {
  const { project, model, onOff, onSimple } = props;
  const [css] = useStyletron();
  const { mutate, data: entrance, error } = useOpenVsCode(project, model);
  useFilesState(project, model, true); // what is saved there changes what can be trained
  const [isShown, setIsShown] = useState(false);
  // What VS Code had not saved when it lost its server. It stays here until it opens again.
  const [left, setLeft] = useState<Unsaved[]>([]);
  const [isReturning, setIsReturning] = useState(false);
  const [round, setRound] = useState(0);
  const until = useRef(0);
  const [isBlocked, setIsBlocked] = useState(false);
  const [tries, setTries] = useState(1);
  const [isSlow, setIsSlow] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const isEntering = useRef(false);
  useKeepKeyboard(frame);
  const open = useCallback(
    (unsaved: Unsaved[]) => mutate(unsaved, { onSuccess: () => setLeft([]) }),
    [mutate]
  );
  const again = () => {
    setIsBlocked(false);
    setIsSlow(false);
    setTries((now) => now + 1);
    open(left);
  };

  useEffect(() => open([]), [open]);
  // VS Code says when it lost its server for ever (editor/fix_vscode.py). A new frame takes the
  // place of the old one: loading the same one again would make the browser ask the person.
  const origin = entrance && new URL(entrance.address).origin;
  useEffect(() => {
    const hear = (event: MessageEvent<{ event?: string; unsaved?: Unsaved[] } | null>) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin) return;
      if (event.data?.event !== 'nexus.gone') return;
      const unsaved = (event.data.unsaved ?? [])
        .filter((one) => one.text.length <= MOST_TEXT)
        .slice(0, MOST_FILES);
      until.current = Date.now() + RETURN_MS;
      isEntering.current = false;
      setLeft(unsaved);
      setIsReturning(true);
      setIsShown(false);
      setIsSlow(false);
      setIsBlocked(false);
      setRound((now) => now + 1);
      open(unsaved);
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [origin, open]);
  useEffect(() => {
    if (!isReturning || !error) return;
    const canWait = error instanceof ApiError && STARTING.includes(error.status);
    const next = setTimeout(
      () => (canWait && Date.now() < until.current ? open(left) : setIsReturning(false)),
      AGAIN_MS
    );
    return () => clearTimeout(next);
  }, [isReturning, error, open, left]);
  // A frame does not say that its page never came, so it is asked before. Then the password goes
  // in a form and never in the address, where the browser would remember it.
  useEffect(() => {
    if (!entrance) return;
    let isOver = false;
    const enter = async () => {
      while (!isOver) {
        try {
          await fetch(entrance.address, { mode: 'no-cors', credentials: 'omit' });
          break;
        } catch {
          // The one beside it answers before VS Code does.
          if (Date.now() < until.current) await new Promise((go) => setTimeout(go, AGAIN_MS));
          else if (!isOver) return setIsBlocked(true);
        }
      }
      if (isOver) return;
      isEntering.current = true;
      form.current?.submit();
    };
    void enter();
    return () => {
      isOver = true;
    };
  }, [entrance]);
  const isOff = error instanceof ApiError && OFF.includes(error.status);
  useEffect(() => {
    if (isOff && !isReturning && left.length === 0) onOff();
  }, [isOff, isReturning, left, onOff]);
  useEffect(() => {
    if (isShown) return;
    const slow = setTimeout(() => setIsSlow(true), SLOW_MS);
    return () => clearTimeout(slow);
  }, [isShown, tries]);

  return (
    <div
      className={css({
        position: 'relative',
        flex: '1 1 auto',
        minHeight: 0,
        backgroundColor: '#F8F8F8',
        [STACKED]: { height: '85vh', flex: 'none' },
      })}
    >
      {!isShown && (
        <div
          className={css({
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeContent: 'center',
            justifyItems: 'center',
            gap: '12px',
            padding: '24px',
            backgroundColor: '#F6FAFB',
          })}
        >
          {isReturning && !isBlocked ? (
            <>
              <Loading />
              <span role="status">VS Code lost its server. It is opening again.</span>
            </>
          ) : error ? (
            <Problem error={error} />
          ) : isBlocked ? (
            <span role="alert">
              This browser cannot reach VS Code. Something in the network can be stopping it.
            </span>
          ) : (
            <Loading />
          )}
          {left.length > 0 && !isReturning && (
            <span role="alert">
              What you wrote in {left.map((one) => one.path).join(', ')} is only in this page. Do
              not close it before VS Code opens.
            </span>
          )}
          {isSlow && !error && !isBlocked && !isReturning && (
            <span role="status">VS Code is taking long to open.</span>
          )}
          {(isBlocked || (!isReturning && (error || isSlow))) && (
            <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
              <Button onClick={again}>Try again</Button>
              {left.length === 0 && (
                <Button kind="secondary" onClick={onSimple}>
                  Use the simple editor
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {entrance && (
        <form ref={form} method="post" action={entrance.address} target={FRAME} hidden>
          {Object.entries(entrance.fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
        </form>
      )}
      <iframe
        key={round}
        ref={frame}
        name={FRAME}
        title="VS Code"
        // With the address: without it, it would be the one in `src`, and a form opens this frame.
        allow={
          origin &&
          ['clipboard-read', 'clipboard-write', 'fullscreen']
            .map((one) => `${one} ${origin}`)
            .join('; ')
        }
        onLoad={() => {
          if (!isEntering.current) return;
          setIsShown(true);
          setIsReturning(false);
        }}
        className={css({ display: 'block', width: '100%', height: '100%', border: 0 })}
      />
    </div>
  );
}
