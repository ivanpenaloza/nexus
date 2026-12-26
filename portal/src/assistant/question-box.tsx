import { useEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { IconButton } from './icon-button';
import { useMicrophone } from './use-microphone';
import { VoiceBars } from './voice-bars';

import type { FormEvent, RefObject } from 'react';

const MOST_LETTERS = 4000;
const TALLEST = 132;

const hasTouchKeyboard = () => window.matchMedia('(pointer: coarse)').matches;

/** Where the person writes or says a question: the microphone, then the arrow that sends it. */
export function QuestionBox(props: {
  boxRef: RefObject<HTMLTextAreaElement>;
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  isAnswering: boolean;
  isConnected: boolean;
  canSpeak: boolean;
}) {
  const [css, theme] = useStyletron();
  const { boxRef, draft, onDraft, isAnswering, isConnected } = props;
  const microphone = useMicrophone(onDraft);
  const isListening = microphone.state === 'listening';
  const isSpeaking = microphone.state !== 'off';
  const canSend = isConnected && !isAnswering && draft.trim() !== '';
  const { cancel } = microphone;
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = 'auto'; // it grows with the question, up to a few lines
    box.style.height = `${Math.min(box.scrollHeight || 24, TALLEST)}px`;
    if (isSpeaking) box.scrollTop = box.scrollHeight;
  }, [boxRef, draft, isSpeaking]);

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    cancel();
    props.onSend();
  };

  return (
    <form ref={form} onSubmit={send} className={css({ margin: 0, padding: '0 16px 16px' })}>
      {microphone.problem && (
        <div
          role="alert"
          className={css({ padding: '0 12px 8px', fontSize: '14px', color: '#8A0031' })}
        >
          {microphone.problem}
        </div>
      )}
      <div
        className={css({
          display: 'flex',
          alignItems: 'flex-end',
          gap: '4px',
          padding: '6px 6px 6px 18px',
          borderRadius: '28px',
          backgroundColor: theme.colors.backgroundPrimary,
          boxShadow: `inset 0 0 0 1.5px ${isListening ? '#E4002B' : '#A9C6CE'}`,
          ':focus-within': {
            boxShadow: `inset 0 0 0 2px ${isListening ? '#E4002B' : '#0B5CAD'}`,
          },
        })}
      >
        <textarea
          ref={boxRef}
          rows={1}
          aria-label="Ask Nexus"
          placeholder={
            !isConnected ? 'Not connected' : isListening ? 'Speak now' : 'Ask, or say it'
          }
          disabled={!isConnected}
          maxLength={MOST_LETTERS}
          value={draft}
          onChange={(event) => {
            // Whoever starts to write has finished speaking: nothing heard later may replace it.
            if (isSpeaking) cancel();
            onDraft(event.target.value);
          }}
          onCompositionStart={cancel} // an accent, before its letter is there
          onKeyDown={(event) => {
            // Enter sends; with Shift it is a new line. Not while an accent is being composed.
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            form.current?.requestSubmit();
          }}
          className={css({
            flex: '1 1 0',
            minWidth: 0,
            margin: '10px 0',
            padding: 0,
            border: 0,
            outline: 0,
            resize: 'none',
            background: 'transparent',
            fontFamily: 'inherit',
            fontSize: '16px',
            lineHeight: '24px',
            color: theme.colors.contentPrimary,
            '::placeholder': { color: '#56707A', opacity: 1 },
          })}
        />
        {isListening && <VoiceBars levels={microphone.levels} />}
        {props.canSpeak && (
          <IconButton
            icon="microphone"
            name={isListening ? 'Stop listening' : 'Speak'}
            isPressed={isSpeaking}
            isDisabled={!isConnected || isAnswering || microphone.state === 'ending'}
            colour={isSpeaking ? '#E4002B' : undefined}
            onPress={() => {
              if (isSpeaking) microphone.stop();
              else void microphone.start(draft);
              // To write at any moment, which ends the recording. On a phone it would open the
              // keyboard over the chat, so there it waits until they have finished speaking.
              if (isSpeaking || !hasTouchKeyboard()) boxRef.current?.focus();
            }}
          />
        )}
        {isAnswering ? (
          <IconButton icon="stop" name="Stop" isMain onPress={props.onStop} />
        ) : (
          <IconButton icon="send" name="Send" isMain isSubmit isDisabled={!canSend} />
        )}
      </div>
    </form>
  );
}
