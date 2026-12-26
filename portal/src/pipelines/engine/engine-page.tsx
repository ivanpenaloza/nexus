import { useStyletron } from 'baseui';

import { Loaded, PageHeader, Problem } from '../../components/layout';
import { Trail } from '../../shell/trail';
import { useEngine, usePipelines } from '../hooks';
import { INK } from '../parts';
import { ChangesCard } from './changes-card';
import { places } from './expected';
import { FaultCard } from './fault-card';
import { faultsOf } from './faults';
import { summaryOf } from './health';
import { PipelinesTable } from './pipelines-table';
import { PlacesCard } from './places-card';
import { CAPTION, LINK } from './styles';

import type { Engine } from '../types';

/** Airflow as an engine: whether it is well, what it does now, and how to help when it is not. */
export function EnginePage() {
  const engine = useEngine();
  return (
    <>
      <Trail steps={[{ label: 'Pipelines', to: '/pipelines' }, { label: 'Engine' }]} />
      <Loaded query={engine}>
        {(loaded) => (
          <>
            {engine.error && <Problem error={engine.error} />}
            <EngineView engine={loaded} />
          </>
        )}
      </Loaded>
    </>
  );
}

function EngineView({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  const pipelines = usePipelines();
  const count = engine.running.length;
  const free = Math.max(0, engine.places.total - engine.places.used);
  const running =
    `Everything works: ${count || 'no'} ${count === 1 ? 'block is' : 'blocks are'} running ` +
    `and ${free ? places(free) : 'no place'} ${free > 1 ? 'are' : 'is'} free.`;
  const column = { display: 'flex', flexDirection: 'column', gap: '20px' } as const;
  return (
    <>
      <PageHeader {...summaryOf(engine, running)} />
      {engine.state !== 'off' && (
        <div className={css(column)}>
          {faultsOf(engine, pipelines.data?.pipelines ?? []).map((fault) => (
            <FaultCard key={fault.id} fault={fault} engine={engine} />
          ))}
          <PlacesCard engine={engine} />
          <div
            className={css({
              display: 'grid',
              alignItems: 'start',
              gap: '20px',
              '@media (min-width: 1200px)': { gridTemplateColumns: 'minmax(0, 1fr) 380px' },
              '@media (max-width: 1199px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
            })}
          >
            <PipelinesTable engine={engine} />
            <ChangesCard engine={engine} />
          </div>
          <OwnScreen engine={engine} />
        </div>
      )}
    </>
  );
}

function OwnScreen({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  if (!engine.screen) return null;
  return (
    <p className={css({ ...CAPTION, margin: 0, color: INK.soft })}>
      For the person who runs the server:{' '}
      {engine.state === 'down' ? (
        'Airflow’s own screen may not open until Airflow answers.'
      ) : (
        <>
          <a href={engine.screen} target="_blank" rel="noopener noreferrer" className={css(LINK)}>
            Airflow’s own screen
          </a>
          , only on this computer.
        </>
      )}
    </p>
  );
}
