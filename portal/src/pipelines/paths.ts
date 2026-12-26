/** Addresses of the pipeline screens. */
export const pipelinePath = (project: string, pipeline: string) =>
  `/p/${project}/pipelines/${pipeline}`;

/** The pipeline with one of its runs, and maybe a block, already chosen. */
export function chosenPath(project: string, pipeline: string, run?: number, block?: string) {
  const query = new URLSearchParams();
  if (run !== undefined) query.set('run', String(run));
  if (block) query.set('block', block);
  const text = query.toString();
  return pipelinePath(project, pipeline) + (text ? `?${text}` : '');
}

export const blockPath = (project: string, pipeline: string, run: number, block: string) =>
  `${pipelinePath(project, pipeline)}/runs/${run}/${block}`;

export type ControlChoice = {
  /** The run shown in the lower card. */
  run?: number;
  block?: string;
  /** Opens that form or question at once. */
  do?: 'start' | 'past' | 'stop' | 'again' | 'mark';
  first?: string;
  last?: string;
};

/** Start, stop or repeat. */
export function controlPath(project: string, pipeline: string, choice: ControlChoice = {}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(choice)) {
    if (value !== undefined) query.set(name, String(value));
  }
  const text = query.toString();
  return `${pipelinePath(project, pipeline)}/control${text ? `?${text}` : ''}`;
}
