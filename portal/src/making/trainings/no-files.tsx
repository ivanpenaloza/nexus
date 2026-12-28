import { Button } from 'baseui/button';
import { useNavigate } from 'react-router-dom';

import { EmptyState, Problem } from '../../components/layout';
import { useCreateFiles } from '../hooks';
import { editorPath } from '../paths';

/** What a model shows before it has files: what they are, and the way to create them. */
export function NoFiles(props: { project: string; model: string; canEdit: boolean }) {
  const { project, model, canEdit } = props;
  const create = useCreateFiles(project, model);
  const navigate = useNavigate();
  return (
    <div style={{ marginBottom: 16 }}>
      <EmptyState
        title="This model has no files yet"
        action={
          canEdit && (
            <Button
              isLoading={create.isPending}
              onClick={() =>
                create.mutate(undefined, {
                  onSuccess: () => navigate(editorPath(project, model)),
                })
              }
            >
              Create the files
            </Button>
          )
        }
      >
        {canEdit
          ? 'Nexus creates folders and files that already train, with trees and with neural networks (scikit-learn or PyTorch). Then you change them here, in the browser.'
          : 'An editor of the project can create them, and train the model here.'}
      </EmptyState>
      {create.error ? <Problem error={create.error} /> : null}
    </div>
  );
}
