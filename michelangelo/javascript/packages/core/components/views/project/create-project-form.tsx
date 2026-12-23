import { useMemo } from 'react';

import { FormDialog } from '#core/components/form/components/form-dialog/form-dialog';
import { SelectField } from '#core/components/form/fields/select/select-field';
import { StringField } from '#core/components/form/fields/string/string-field';
import { TextareaField } from '#core/components/form/fields/textarea/textarea-field';
import { combineValidators } from '#core/components/form/validation/combine-validators';
import { maxLength, regex, required } from '#core/components/form/validation/validators';
import { useStudioMutation } from '#core/hooks/use-studio-mutation/use-studio-mutation';
import {
  K8S_NAME_MAX_LENGTH,
  K8S_NAME_PATTERN,
  K8S_NAME_RULES_MESSAGE,
} from '#core/utils/crd-utils';
import {
  DEFAULT_PROJECT_TIER,
  PROJECT_TIER_OPTIONS,
  RESERVED_PROJECT_NAMES,
  UNASSIGNED_TEAM_ID,
} from './constants';

import type { NewProject, NewProjectFormValues } from './types';

type Props = {
  onClose: () => void;
};

export function CreateProjectForm({ onClose }: Props) {
  const createProjectMutation = useStudioMutation<unknown, NewProject>({
    mutationName: 'CreateProject',
    successOperations: [
      { type: 'toast', message: 'Project created' },
      { type: 'invalidate', targets: ['ListProject'], delayMs: 2000 },
    ],
  });

  const handleCreate = async (values: NewProjectFormValues) => {
    if (createProjectMutation.isPending) return;
    await createProjectMutation.mutateAsync(toNewProject(values));
  };

  // Kept referentially stable so React Final Form doesn't reinitialize on re-renders.
  const initialValues = useMemo<NewProjectFormValues>(
    () => ({ name: '', description: '', tier: DEFAULT_PROJECT_TIER, gitRepo: '', rootDir: '.' }),
    []
  );

  return (
    <FormDialog<NewProjectFormValues>
      isOpen
      onDismiss={onClose}
      heading="New project"
      onSubmit={handleCreate}
      submitLabel="Create project"
      initialValues={initialValues}
    >
      <StringField
        name="name"
        label="Name"
        required
        maxLength={K8S_NAME_MAX_LENGTH}
        validate={combineValidators(
          required(),
          maxLength(K8S_NAME_MAX_LENGTH),
          regex(K8S_NAME_PATTERN, K8S_NAME_RULES_MESSAGE),
          notReserved
        )}
        caption={`${K8S_NAME_RULES_MESSAGE} It cannot be changed later.`}
        placeholder="e.g. mortgage-risk"
      />
      <TextareaField
        name="description"
        label="Description"
        required
        validate={required()}
        caption="What the models in this project are for."
        rows={2}
      />
      <SelectField
        name="tier"
        label="Tier"
        required
        validate={required()}
        options={PROJECT_TIER_OPTIONS}
        clearable={false}
        caption="How critical the project is to the business."
      />
      <StringField
        name="gitRepo"
        label="Code repository"
        required
        validate={required()}
        caption="Where the code of this project's pipelines lives."
        placeholder="e.g. https://git.example.com/risk/mortgage-models.git"
      />
      <StringField
        name="rootDir"
        label="Folder in the repository"
        required
        validate={required()}
        caption="Use . when the project is the whole repository."
      />
    </FormDialog>
  );
}

function notReserved(value: unknown) {
  return typeof value === 'string' &&
    (RESERVED_PROJECT_NAMES.includes(value) || value.startsWith('kube-'))
    ? 'This name is reserved.'
    : undefined;
}

/** A project lives in a namespace of its own name; the creator becomes its owner. */
function toNewProject(values: NewProjectFormValues): NewProject {
  return {
    metadata: { name: values.name, namespace: values.name },
    spec: {
      description: values.description.trim(),
      owner: { owningTeam: UNASSIGNED_TEAM_ID, owners: [] },
      tier: values.tier,
      gitRepo: values.gitRepo.trim(),
      rootDir: values.rootDir.trim(),
    },
  };
}
