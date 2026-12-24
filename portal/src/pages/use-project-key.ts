import { useParams } from 'react-router-dom';

/** The project named in the address. */
export function useProjectKey(): string {
  const { project } = useParams();
  if (!project) throw new Error('This page needs a project in its address');
  return project;
}
