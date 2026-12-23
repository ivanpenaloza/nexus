export interface ProjectOwnerData {
  spec?: {
    owner?: {
      team?: { displayName?: string; url?: string };
      owningTeam?: string;
      owners?: string[];
    };
  };
}

export interface NewProjectFormValues extends Record<string, unknown> {
  name: string;
  description: string;
  tier: number;
  gitRepo: string;
  rootDir: string;
}

export interface NewProject extends Record<string, unknown> {
  metadata: { name: string; namespace: string };
  spec: {
    description: string;
    owner: { owningTeam: string; owners: string[] };
    tier: number;
    gitRepo: string;
    rootDir: string;
  };
}
