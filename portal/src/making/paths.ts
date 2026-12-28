/** Where each screen of making a model is. */
export const systemPath = (project: string) => `/p/${project}/system`;
export const flowPath = (project: string) => `/p/${project}/data-and-features`;
export const modelPath = (project: string, model: string) => `/p/${project}/models/${model}`;
/** With a panel, it opens also for whoever left the results folded. */
export const editorPath = (
  project: string,
  model: string,
  training?: string,
  panel?: 'train' | 'version'
) => {
  const about = new URLSearchParams({ ...(training && { training }), ...(panel && { panel }) });
  return `${modelPath(project, model)}/editor?${about}`.replace(/\?$/, '');
};
export const productionPath = (project: string, model: string) =>
  `${modelPath(project, model)}/production`;
