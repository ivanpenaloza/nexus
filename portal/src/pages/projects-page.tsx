import { useState } from 'react';
import { Button } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Textarea } from 'baseui/textarea';
import { useNavigate } from 'react-router-dom';

import { useCreateProject, useProjects } from '../api/hooks';
import { DataTable } from '../components/data-table';
import { FormDialog } from '../components/form-dialog';
import { formatDate, KEY_PATTERN, toKey } from '../components/format';
import { EmptyState, Loaded, PageHeader } from '../components/layout';
import { SampleTag } from '../components/tags';
import { TextLink } from '../components/text-link';

import type { Project } from '../api/types';
import type { Column } from '../components/data-table';

const ROLE_LABELS = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

const COLUMNS: Column<Project>[] = [
  {
    header: 'Project',
    cell: (p) => (
      <>
        <TextLink to={`/p/${p.key}`}>{p.name}</TextLink> {p.is_sample && <SampleTag />}
      </>
    ),
  },
  { header: 'What it is for', cell: (p) => p.description || '—' },
  { header: 'Models', cell: (p) => p.models, align: 'right', narrow: true },
  { header: 'Evaluations', cell: (p) => p.evaluations, align: 'right', narrow: true },
  { header: 'Your role', cell: (p) => ROLE_LABELS[p.role], narrow: true },
  { header: 'Created', cell: (p) => formatDate(p.created_at), narrow: true },
];

export function ProjectsPage() {
  const projects = useProjects();
  const [isCreating, setIsCreating] = useState(false);
  const newProject = <Button onClick={() => setIsCreating(true)}>New project</Button>;

  return (
    <>
      <PageHeader
        title="Projects"
        lead="A project groups the models of one use case, with their evaluations and the people who work on them."
        actions={projects.data?.length ? newProject : undefined}
      />
      <Loaded query={projects}>
        {(rows) =>
          rows.length ? (
            <DataTable caption="Projects" columns={COLUMNS} rows={rows} rowKey={(p) => p.key} />
          ) : (
            <EmptyState title="No projects yet" action={newProject}>
              Create the first project, then register a model in it and evaluate it on a file of
              scored records.
            </EmptyState>
          )
        }
      </Loaded>
      {isCreating && <NewProjectDialog onClose={() => setIsCreating(false)} />}
    </>
  );
}

function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const create = useCreateProject();
  const [name, setName] = useState('');
  const [key, setKey] = useState<string>();
  const [description, setDescription] = useState('');
  const identifier = key ?? toKey(name);
  const identifierProblem =
    identifier && !KEY_PATTERN.test(identifier)
      ? 'Use lower-case letters, digits and hyphens; start and end with a letter or digit.'
      : undefined;

  const handleSubmit = () =>
    create.mutate(
      { key: identifier, name: name.trim(), description },
      { onSuccess: (project) => navigate(`/p/${project.key}`) }
    );

  return (
    <FormDialog
      title="New project"
      submitLabel="Create project"
      isSaving={create.isPending}
      error={create.error}
      canSubmit={Boolean(name.trim() && identifier && !identifierProblem)}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <FormControl label="Name">
        <Input
          id="project-name"
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          placeholder="e.g. Retail credit risk"
          autoFocus
        />
      </FormControl>
      <FormControl
        label="Identifier"
        caption="Appears in addresses. It cannot be changed later."
        error={identifierProblem}
      >
        <Input
          id="project-key"
          value={identifier}
          onChange={(event) => setKey(event.currentTarget.value)}
          error={Boolean(identifierProblem)}
        />
      </FormControl>
      <FormControl label="What it is for (optional)">
        <Textarea
          id="project-description"
          value={description}
          onChange={(event) => setDescription(event.currentTarget.value)}
          rows={2}
        />
      </FormControl>
    </FormDialog>
  );
}
