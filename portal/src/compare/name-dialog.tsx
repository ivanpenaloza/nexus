import { useState } from 'react';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';

import { FormDialog } from '../components/form-dialog';

/** Asks for the name of a comparison. */
export function NameDialog(props: {
  title: string;
  about?: string;
  submitLabel: string;
  name?: string;
  isSaving: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(props.name ?? '');
  return (
    <FormDialog
      title={props.title}
      submitLabel={props.submitLabel}
      isSaving={props.isSaving}
      error={props.error}
      canSubmit={Boolean(name.trim())}
      onSubmit={() => props.onSubmit(name.trim())}
      onClose={props.onClose}
    >
      <FormControl label="Name" caption={props.about}>
        <Input
          id="comparison-name"
          value={name}
          maxLength={80}
          placeholder="e.g. Version 3 against version 2, August"
          onChange={(event) => setName(event.currentTarget.value)}
          autoFocus
        />
      </FormControl>
    </FormDialog>
  );
}
