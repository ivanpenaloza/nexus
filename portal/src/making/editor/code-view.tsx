import { useEffect, useRef } from 'react';
import { indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { Annotation, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';

import { MONO } from '../../pipelines/parts';

import type { Extension } from '@codemirror/state';

const COLORS = HighlightStyle.define([
  { tag: [tags.keyword, tags.definition(tags.propertyName)], color: '#0B5CAD' },
  { tag: [tags.string, tags.special(tags.string)], color: '#9A3B12' },
  { tag: [tags.comment, tags.meta], color: '#56707A' },
  { tag: [tags.number, tags.bool, tags.null], color: '#0A6B3D' },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.function(tags.definition(tags.variableName)),
      tags.className,
    ],
    color: '#6A3FB5',
  },
  { tag: tags.heading, color: '#0B5CAD', fontWeight: '700' },
]);

const LOOK = EditorView.theme({
  '&': { height: '100%', fontSize: '14px', color: '#1B2B30', backgroundColor: '#FFFFFF' },
  '&.cm-focused': { outline: '2px solid #0B5CAD', outlineOffset: '-2px' },
  '.cm-scroller': { fontFamily: MONO, lineHeight: '22px' },
  '.cm-content': { padding: '12px 0' },
  '.cm-gutters': { backgroundColor: '#FFFFFF', color: '#56707A', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '36px', padding: '0 8px 0 12px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#F3F9FA' },
});

/** The language of a file, from the end of its name. The rest is shown without colours. */
function languageOf(path: string): Extension {
  if (path.endsWith('.py')) return [python(), indentUnit.of('    ')];
  if (/\.ya?ml$/.test(path)) return yaml();
  if (path.endsWith('.md')) return markdown();
  return [];
}

/** Marks a change that did not come from the person. */
const fromOutside = Annotation.define<boolean>();

/** The text of one file, with colours. Each file keeps its own way back (Ctrl+Z). */
export function CodeView(props: {
  path: string;
  text: string;
  isReadOnly: boolean;
  onWrite: (path: string, text: string) => void;
  onSave: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>();
  const states = useRef(new Map<string, EditorState>());
  const shown = useRef('');
  const now = useRef(props);
  now.current = props;
  const { path, text, isReadOnly } = props;

  useEffect(() => {
    if (!host.current) return;
    const all = states.current;
    view.current = new EditorView({ parent: host.current });
    return () => {
      view.current?.destroy();
      view.current = undefined;
      shown.current = '';
      all.clear();
    };
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    if (shown.current !== path) {
      if (shown.current) states.current.set(shown.current, editor.state);
      shown.current = path;
      const known = states.current.get(path);
      editor.setState(
        known && known.readOnly === isReadOnly
          ? known
          : EditorState.create({
              doc: text,
              extensions: [
                // First, so that Ctrl+S never opens the window of the browser.
                keymap.of([
                  {
                    key: 'Mod-s',
                    preventDefault: true,
                    run: () => {
                      now.current.onSave();
                      return true;
                    },
                  },
                  indentWithTab,
                ]),
                basicSetup,
                syntaxHighlighting(COLORS),
                LOOK,
                languageOf(path),
                EditorState.readOnly.of(isReadOnly),
                EditorView.contentAttributes.of({
                  'aria-label': `Code of ${path}`,
                  'aria-description': 'Press Escape and then Tab to leave the code.',
                }),
                EditorView.updateListener.of((update) => {
                  const isOurs = update.transactions.some((t) => t.annotation(fromOutside));
                  if (!update.docChanged || isOurs) return;
                  now.current.onWrite(path, update.state.doc.toString());
                }),
              ],
            })
      );
    }
    // The text changed somewhere else: another person, or files brought back.
    if (editor.state.doc.toString() !== text) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: text },
        annotations: fromOutside.of(true),
      });
    }
  }, [path, text, isReadOnly]);

  return <div ref={host} style={{ height: '100%', minHeight: 0, overflow: 'hidden' }} />;
}
