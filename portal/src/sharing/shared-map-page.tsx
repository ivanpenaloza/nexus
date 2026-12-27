import { useProject, useTools } from '../api/hooks';
import { Loaded, PageHeader } from '../components/layout';
import { LoadPlaces } from '../tools/maps/maps-tab';
import { SHARED_PROJECT } from './open-share';

/** The one map of a share, with every month and version of its model. */
export function SharedMapPage() {
  const project = useProject(SHARED_PROJECT);
  const tools = useTools(SHARED_PROJECT);
  return (
    <Loaded query={project}>
      {(loaded) => (
        <Loaded query={tools}>
          {([tool]) => (
            <>
              <PageHeader title={tool.name} />
              <LoadPlaces project={loaded} tool={tool} />
            </>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
