import { useCallback, useEffect, useRef, useState } from 'react';

import { useApi } from '../api/api-context';
import { joinPhrases, SoundPieces } from './sound';
import { Levels, Voice } from './voice';

import type { HeardEvent } from './types';

const LAST_WORDS_MS = 4000;

type Session = { stop: () => void; cancel: () => void };

/**
 * Writes down what the person says. `onText` gets the whole text again each time, starting with
 * what was already written, so they can read and correct it before they send it.
 */
export function useMicrophone(onText: (text: string) => void) {
  const { api } = useApi();
  const [state, setState] = useState<'off' | 'starting' | 'listening' | 'ending'>('off');
  const [problem, setProblem] = useState<string>();
  const [levels] = useState(() => new Levels());
  const session = useRef<Session>();
  const write = useRef(onText);
  useEffect(() => {
    write.current = onText;
  });
  useEffect(() => () => session.current?.cancel(), []);

  const start = useCallback(
    async (before: string) => {
      if (session.current) return;
      const phrases = new Map<string, string>();
      let isOver = false;
      let sound: MediaStream | undefined;
      let context: AudioContext | undefined;
      const opened: { line?: WebSocket } = {};
      let timer: ReturnType<typeof setTimeout> | undefined;

      const quiet = () => {
        levels.clear();
        sound?.getTracks().forEach((track) => track.stop());
        if (context && context.state !== 'closed') void context.close();
      };
      const finish = (message?: string) => {
        if (isOver) return;
        isOver = true;
        clearTimeout(timer);
        quiet();
        opened.line?.close();
        session.current = undefined;
        setState('off');
        if (message) setProblem(message);
      };
      setProblem(undefined);
      setState('starting');
      session.current = { stop: finish, cancel: finish };

      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
        sound = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
        if (isOver) return quiet();
        context = new AudioContext();
        await context.audioWorklet.addModule('/microphone.js');
        if (isOver) return;
      } catch (error) {
        return finish(whyNot(error));
      }

      const line = api.open('/assistant/speech');
      opened.line = line;
      const pieces = new SoundPieces(context.sampleRate, (piece) => {
        if (line.readyState === WebSocket.OPEN) line.send(piece);
      });
      const voice = new Voice(context.sampleRate, levels.push);
      const microphone = new AudioWorkletNode(context, 'nexus-microphone');
      const end = () => {
        if (isOver || timer) return;
        setState('ending');
        quiet();
        pieces.flush();
        if (line.readyState !== WebSocket.OPEN) return finish();
        line.send('end');
        timer = setTimeout(finish, LAST_WORDS_MS); // the last words are still being understood
      };
      session.current = { stop: end, cancel: finish };

      const input = context.createMediaStreamSource(sound);
      line.onmessage = ({ data }) => {
        if (isOver) return; // the person is already writing
        const event = JSON.parse(String(data)) as HeardEvent;
        if (event.type === 'ready') {
          if (timer) return;
          microphone.port.onmessage = ({ data }) => {
            if (timer || isOver) return;
            pieces.add(data as Float32Array);
            voice.add(data as Float32Array);
          };
          input.connect(microphone);
          setState('listening');
        } else if (event.type === 'heard') {
          phrases.set(event.id, event.text);
          if (event.text) voice.understood();
          write.current(joinPhrases(before, phrases));
        } else {
          finish(event.type === 'problem' ? event.message : undefined);
        }
      };
      line.onclose = () => finish(timer ? undefined : 'The microphone stopped. Press it again.');
    },
    [api, levels]
  );

  return {
    state,
    problem,
    /** How loud the person speaks now. */
    levels,
    start,
    /** Ends, and waits for the last words. */
    stop: useCallback(() => session.current?.stop(), []),
    /** Ends at once, and hears nothing more: the person writes, sends or closes the window. */
    cancel: useCallback(() => session.current?.cancel(), []),
  };
}

function whyNot(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') {
    return 'The browser does not let Nexus use the microphone. Allow it beside the address of the page.';
  }
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotSupportedError') return 'This browser cannot use the microphone here.';
  return 'The microphone could not start. Try again.';
}
