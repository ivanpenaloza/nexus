import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useProjects } from '../../api/hooks';
import { FormDialog } from '../../components/form-dialog';
import { Loaded } from '../../components/layout';
import { useCreatePipeline, usePipelineChoices, useScheduleCheck } from '../hooks';
import { pipelinePath } from '../paths';
import { ChoiceField, TextField } from './fields';
import { KindChoice } from './kind-choice';
import { NextTimes } from './next-times';
import { NOTHING, readMaterial, whyNotOf } from './material';
import { MaterialFields } from './material-fields';
import { checkChoice, NEW_CHOICE } from './schedule-choice';
import { ScheduleFields } from './schedule-fields';

import type { Kind } from './kind-choice';
import type { Material } from './material';

/** Creates a pipeline. Without a project, it asks for one first. */
export function NewPipelineDialog(props: { project?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const create = useCreatePipeline();
  const [pickedProject, setPickedProject] = useState<string>();
  const [name, setName] = useState('');
  const [pickedKind, setPickedKind] = useState<Kind>();
  const [material, setMaterial] = useState<Material>(NOTHING);
  const [choice, setChoice] = useState(NEW_CHOICE);

  const projects = useProjects();
  const own = (projects.data ?? []).filter((project) => project.role !== 'viewer');
  const project = props.project ?? pickedProject ?? own[0]?.key;
  const choices = usePipelineChoices(project);

  const whyNot = choices.data ? whyNotOf(choices.data) : {};
  const possible = (['score', 'train', 'repeat'] as const).filter((kind) => !whyNot[kind]);
  const kind = pickedKind && possible.includes(pickedKind) ? pickedKind : possible[0];
  const made = choices.data && kind ? readMaterial(kind, material, choices.data) : null;
  const checked = checkChoice(choice);
  const check = useScheduleCheck(checked.schedule);
  const isKnown =
    checked.schedule === null || Boolean(check.data?.next_runs.length && !check.error);

  const handleCreate = () => {
    if (!project || !kind || !made) return;
    create.mutate(
      {
        project,
        body: {
          name: name.trim(),
          kind,
          ...made,
          schedule: checked.schedule,
          finish_by: checked.finish_by,
        },
      },
      {
        onSuccess: (pipeline) => {
          props.onClose();
          navigate(pipelinePath(pipeline.project, pipeline.key));
        },
      }
    );
  };

  return (
    <FormDialog
      title="New pipeline"
      submitLabel="Create pipeline"
      isWide
      isSaving={create.isPending}
      error={create.error}
      canSubmit={Boolean(name.trim() && made && checked.isRight && isKnown)}
      onSubmit={handleCreate}
      onClose={props.onClose}
    >
      {!props.project && (
        <Loaded query={projects}>
          {() =>
            own.length ? (
              <ChoiceField
                label="Project"
                options={own.map(({ key, name: label }) => ({ id: key, label }))}
                value={project ?? ''}
                onChange={(id) => {
                  setPickedProject(id);
                  setMaterial(NOTHING);
                }}
              />
            ) : (
              <p>You need to be an editor or an owner of a project to create a pipeline.</p>
            )
          }
        </Loaded>
      )}
      {project && (
        <>
          <TextField label="Name" maxLength={80} value={name} onChange={setName} />
          <Loaded query={choices}>
            {(data) => (
              <>
                <KindChoice value={kind} whyNot={whyNot} onPick={setPickedKind} />
                {kind && (
                  <MaterialFields
                    kind={kind}
                    choices={data}
                    material={material}
                    onChange={setMaterial}
                  />
                )}
              </>
            )}
          </Loaded>
          <ScheduleFields choice={choice} checked={checked} onChange={setChoice} />
          {checked.schedule && <NextTimes schedule={checked.schedule} check={check} />}
        </>
      )}
    </FormDialog>
  );
}
