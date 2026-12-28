/** Where each screen of making a model is. */
export const systemPath = (project: string) => `/p/${project}/system`;
export const flowPath = (project: string) => `/p/${project}/data-and-features`;
export const modelPath = (project: string, model: string) => `/p/${project}/models/${model}`;
export const editorPath = (project: string, model: string, training?: string) =>
  `${modelPath(project, model)}/editor${training ? `?training=${training}` : ''}`;
export const vscodePath = (project: string, model: string) => `${modelPath(project, model)}/vscode`;
export const productionPath = (project: string, model: string) =>
  `${modelPath(project, model)}/production`;
