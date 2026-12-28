/** Addresses of the data of a project. */
export const dataPath = (project: string) => `/p/${project}?tab=data`;
export const tablePath = (project: string, table: string) => `/p/${project}/data/${table}`;
