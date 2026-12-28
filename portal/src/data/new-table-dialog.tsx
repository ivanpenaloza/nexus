import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { FormDialog } from '../components/form-dialog';
import { toKey } from '../components/format';
import { Problem } from '../components/layout';
import { TextLink } from '../components/text-link';
import { INK } from '../pipelines/parts';
import { Fields, TextField, Wrong } from './fields';
import { Busy, FileDrop } from './file-drop';
import { useCreateTable, useLookAtFile, useUploadVersion } from './hooks';
import { tablePath } from './paths';
import { problemOf, toRules } from './rules';
import { ArrivalForm, ColumnsForm } from './rules-form';

import type { Rules } from './types';

const STEPS = ['The file', 'Its columns', 'How it arrives'];

/** "card_accounts-2026-08.csv" as "Card accounts": a first idea of the name. */
export function nameOf(filename: string): string {
  const words = filename
    .replace(/\.[^.]+$/, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !/^\d+$/.test(word))
    .join(' ');
  return words && words[0].toUpperCase() + words.slice(1);
}

/** A new table from its first file: Nexus looks at it, and a person corrects what it thought. */
export function NewTableDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const navigate = useNavigate();
  const look = useLookAtFile(project);
  const create = useCreateTable(project);
  const upload = useUploadVersion(project);
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState<Rules>();

  const made = create.data;
  const isSaving = create.isPending || upload.isPending;
  const problem = rules && problemOf(rules);

  const handleFile = (chosen: File) => {
    setFile(chosen);
    setRules(undefined);
    look.mutate(chosen, {
      onSuccess: (idea) => {
        setRules(toRules(idea));
        setName((typed) => typed || nameOf(chosen.name));
        setStep(1);
      },
    });
  };
  const send = (table: string) =>
    upload.mutate({ table, file: file! }, { onSuccess: () => navigate(tablePath(project, table)) });
  const handleSubmit = () => {
    if (step < 2) setStep(step + 1);
    else if (made) send(made.key);
    else {
      create.mutate(
        { name: name.trim(), description: description.trim(), rules: rules! },
        { onSuccess: (table) => send(table.key) }
      );
    }
  };
  const canGoOn = [
    Boolean(rules) && !look.isPending,
    Boolean(toKey(name)),
    Boolean(toKey(name)) && !problem,
  ][step];

  return (
    <FormDialog
      title="New table"
      submitLabel={step < 2 ? 'Next' : made ? 'Upload again' : 'Create and upload'}
      isWide
      isSaving={isSaving}
      error={create.error ?? upload.error}
      canSubmit={canGoOn}
      onBack={step > 0 && !made ? () => setStep(step - 1) : undefined}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <Steps now={step} />
      {step === 0 && (
        <Fields>
          <FileDrop
            label="for the new table"
            file={file}
            isBusy={look.isPending}
            onFile={handleFile}
          />
          {look.isPending && <Busy>Looking at its columns</Busy>}
          {look.error ? <Problem error={look.error} /> : null}
        </Fields>
      )}
      {step === 1 && rules && (
        <Fields>
          <TextField label="Name of the table" value={name} onChange={setName} />
          <p style={{ margin: 0, fontSize: 14, lineHeight: '20px', color: INK.soft }}>
            Nexus looked at {file?.name} and thinks that its columns are these. Correct what is
            wrong.
          </p>
          <ColumnsForm rules={rules} onChange={setRules} />
        </Fields>
      )}
      {step === 2 && rules && (
        <Fields>
          {/* Once the table is there, only its file can still be missing. */}
          <fieldset
            disabled={Boolean(made)}
            style={{ minWidth: 0, margin: 0, padding: 0, borderWidth: 0 }}
          >
            <Fields>
              <TextField
                label="What it has (optional)"
                placeholder="e.g. One row for each card and month"
                value={description}
                onChange={setDescription}
              />
              <ArrivalForm rules={rules} onChange={setRules} />
            </Fields>
          </fieldset>
          {problem && <Wrong>{problem}</Wrong>}
          {isSaving && <Busy>{`Keeping ${file?.name} in bronze`}</Busy>}
          {made && upload.error ? (
            <Wrong>
              The table was created, but this file did not arrive.{' '}
              <TextLink to={tablePath(project, made.key)}>Open {made.name}</TextLink>
            </Wrong>
          ) : null}
        </Fields>
      )}
    </FormDialog>
  );
}

function Steps({ now }: { now: number }) {
  return (
    <ol
      aria-label="Steps"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '4px 22px',
        margin: '0 0 20px',
        padding: 0,
        listStyle: 'none',
        fontSize: 14,
      }}
    >
      {STEPS.map((step, i) => (
        <li
          key={step}
          aria-current={i === now ? 'step' : undefined}
          style={{
            paddingBottom: 4,
            borderBottom: `3px solid ${i === now ? '#003746' : 'transparent'}`,
            fontWeight: i === now ? 700 : 500,
            color: i === now ? INK.strong : INK.soft,
          }}
        >
          {i + 1}. {step}
        </li>
      ))}
    </ol>
  );
}
