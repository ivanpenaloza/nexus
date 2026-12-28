import { useState } from 'react';

import { FormDialog } from '../components/form-dialog';
import { Fields, Help } from './fields';
import { Busy, FileDrop } from './file-drop';
import { useUploadVersion } from './hooks';

import type { TableDetail } from './types';

/** A new file for a table. Nexus keeps it in bronze, and cleans it by itself. */
export function UploadDialog(props: { project: string; table: TableDetail; onClose: () => void }) {
  const { project, table, onClose } = props;
  const upload = useUploadVersion(project);
  const [file, setFile] = useState<File>();
  return (
    <FormDialog
      title={`Upload a file to ${table.name}`}
      submitLabel="Upload"
      isSaving={upload.isPending}
      error={upload.error}
      canSubmit={Boolean(file)}
      onSubmit={() => upload.mutate({ table: table.key, file: file! }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Fields>
        <FileDrop
          label={`for ${table.name}`}
          file={file}
          isBusy={upload.isPending}
          onFile={(chosen) => {
            setFile(chosen);
            upload.reset();
          }}
        />
        {upload.isPending ? (
          <Busy>Keeping it in bronze</Busy>
        ) : (
          <Help>
            {table.rules?.adds
              ? 'Bring only what is new: the rows of the files before it still count.'
              : 'Bring everything: this file takes the place of the one before it, which is kept.'}
          </Help>
        )}
      </Fields>
    </FormDialog>
  );
}
