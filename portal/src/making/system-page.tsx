import { forwardRef, useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useSearchParams } from 'react-router-dom';

import { useProject } from '../api/hooks';
import { Loaded, PageHeader } from '../components/layout';
import { TextLink } from '../components/text-link';
import { SelectField } from '../data/fields';
import { useProjectKey } from '../pages/use-project-key';
import { INK, LINE } from '../pipelines/parts';
import { Trail } from '../shell/trail';
import { useSystem } from './hooks';
import { Drawing } from './map/drawing';
import { isLit, partsOf, TRIPS } from './map/parts';
import { LogoNames } from './map/technologies';
import { useTrip } from './map/use-trip';
import { flowPath, modelPath, productionPath } from './paths';
import { Pills } from './pills';
import { ProcessSteps } from './process-steps';

import type { ReactNode, RefObject } from 'react';
import type { Zone } from './map/drawing';
import type { Part, TripName } from './map/parts';
import type { System } from './types';

const TRIP_NAMES = (Object.keys(TRIPS) as TripName[]).map((id) => ({ id, label: TRIPS[id].name }));

/** How everything fits together, from the data to production, with what this project has now. */
export function SystemPage() {
  const project = useProjectKey();
  const about = useProject(project);
  const system = useSystem(project);
  const trip = useTrip();
  const [params, setParams] = useSearchParams();
  const models = system.data?.models ?? [];
  const model = models.find(({ key }) => key === params.get('model')) ?? models[0];

  return (
    <>
      <ProcessSteps project={project} model={model?.key} here="system" />
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: about.data?.name ?? project, to: `/p/${project}` },
          { label: 'The whole system' },
        ]}
      />
      <PageHeader
        title="The whole system"
        lead="From the data to a model in production. Press a part to see what it does and what there is now."
        actions={
          <>
            {models.length > 1 && (
              <SelectField
                label="Model"
                options={models.map(({ key, name }) => ({ id: key, label: name }))}
                value={model.key}
                onChange={(key) => setParams({ model: key ?? '' }, { replace: true })}
              />
            )}
            <span style={{ fontWeight: 600 }}>Follow a process</span>
            <Pills
              label="Follow a process"
              options={TRIP_NAMES}
              value={trip.name}
              isDisabled={!system.data}
              onChange={trip.start}
            />
          </>
        }
      />
      <Loaded query={system}>
        {(loaded) => <Map project={project} system={loaded} model={model} trip={trip} />}
      </Loaded>
    </>
  );
}

function Map(props: {
  project: string;
  system: System;
  model: System['models'][number] | undefined;
  trip: ReturnType<typeof useTrip>;
}) {
  const { project, system, model, trip } = props;
  const [chosen, setChosen] = useState('store');
  const parts = partsOf(project, system, model);
  const part = parts.find(({ id }) => id === chosen) ?? parts[0];
  const { step } = trip;
  const area = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useSeeWhatIsLit(area, text, step ? `${trip.name}/${trip.at}` : undefined);
  const zones: Zone[] = [
    {
      name: '1. Data pipeline',
      to: flowPath(project),
      box: { left: 0, top: 0, width: 600, height: 300 },
    },
    {
      name: '2. Feature pipeline',
      to: flowPath(project),
      box: { left: 680, top: 0, width: 680, height: 580 },
    },
    {
      name: '3. Training pipeline',
      to: model ? modelPath(project, model.key) : `/p/${project}`,
      box: { left: 0, top: 316, width: 600, height: 264 },
    },
    {
      name: '4. Production pipeline',
      to: model ? productionPath(project, model.key) : `/p/${project}`,
      box: { left: 520, top: 626, width: 840, height: 136 },
    },
  ];
  return (
    <div ref={area}>
      <TextBar ref={text}>
        {step ? <StepText trip={trip} text={step.text} /> : <PartText part={part} />}
      </TextBar>
      <Drawing
        zones={zones}
        parts={parts}
        lit={(id) => (step ? isLit(step, id) : id === part.id)}
        litWires={step?.wires ?? []}
        onLook={(id) => {
          trip.leave();
          setChosen(id);
        }}
      />
    </div>
  );
}

/** While a process is followed, the page moves until the lit parts can be seen under the text. */
function useSeeWhatIsLit(
  area: RefObject<HTMLDivElement>,
  text: RefObject<HTMLDivElement>,
  step: string | undefined
) {
  useEffect(() => {
    if (!step || !area.current || !text.current) return;
    const lit = [...area.current.querySelectorAll('[data-part][aria-pressed=true]')].map((one) =>
      one.getBoundingClientRect()
    );
    if (!lit.length) return;
    const covered = text.current.offsetHeight;
    const top = Math.min(...lit.map((one) => one.top)) + window.scrollY;
    const bottom = Math.max(...lit.map((one) => one.bottom)) + window.scrollY;
    let to = window.scrollY;
    if (bottom > to + window.innerHeight - 16) to = bottom - window.innerHeight + 24;
    if (top < to + covered + 8) to = top - covered - 16;
    if (Math.abs(to - window.scrollY) < 2) return;
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: Math.max(0, to), behavior: isCalm ? 'auto' : 'smooth' });
  }, [area, text, step]);
}

/** It stays on top while the page moves. */
const TextBar = forwardRef<HTMLDivElement, { children: ReactNode }>(function TextBar(
  { children },
  ref
) {
  const [css] = useStyletron();
  return (
    <div
      ref={ref}
      className={css({
        position: 'sticky',
        top: 0,
        zIndex: 1,
        padding: '8px 0 12px',
        backgroundColor: '#F6FAFB',
      })}
    >
      <section
        aria-label="Details"
        aria-live="polite"
        className={css({
          boxSizing: 'border-box',
          // The part with the most lines, so the map does not move when another one is pressed.
          minHeight: '138px',
          padding: '16px 22px',
          border: `1px solid ${LINE}`,
          borderRadius: '16px',
          backgroundColor: '#FFFFFF',
          fontSize: '15px',
          lineHeight: '22px',
        })}
      >
        {children}
      </section>
    </div>
  );
});

function PartText({ part }: { part: Part }) {
  const [css] = useStyletron();
  const row = css({ display: 'flex', gap: '12px' });
  const name = css({ flexShrink: 0, width: '110px', color: INK.soft });
  const value = css({ margin: 0, fontWeight: 600, overflowWrap: 'anywhere' });
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))',
        gap: '10px 40px',
      })}
    >
      <div>
        <h2 className={css({ margin: 0, fontSize: '18px', lineHeight: '24px' })}>{part.name}</h2>
        <p className={css({ margin: '4px 0 0' })}>{part.about}</p>
      </div>
      <dl className={css({ display: 'grid', alignContent: 'start', gap: '5px', margin: 0 })}>
        {part.uses && (
          <div className={row}>
            <dt className={name}>Technology</dt>
            <dd className={value}>
              <LogoNames uses={part.uses} />
            </dd>
          </div>
        )}
        <div className={row}>
          <dt className={name}>Now</dt>
          <dd className={value}>{part.now}</dd>
        </div>
        {part.place && (
          <div className={row}>
            <dt className={name}>Where it is</dt>
            <dd className={value}>{part.place}</dd>
          </div>
        )}
        {part.link && (
          <div className={row}>
            <dt className={name}>Go there</dt>
            <dd className={value}>
              <TextLink to={part.link.to}>{part.link.label}</TextLink>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function StepText({ trip, text }: { trip: ReturnType<typeof useTrip>; text: string }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' })}
    >
      <div className={css({ flex: '1 1 300px' })}>
        <p className={css({ margin: 0, color: INK.soft, fontSize: '14px' })}>
          Step {trip.at + 1} of {trip.count}
        </p>
        <p
          className={css({
            margin: '2px 0 0',
            fontSize: '18px',
            lineHeight: '26px',
            fontWeight: 600,
          })}
        >
          {text}
        </p>
      </div>
      <Button kind="secondary" size="compact" disabled={trip.at === 0} onClick={trip.back}>
        Back
      </Button>
      <Button
        kind="secondary"
        size="compact"
        onClick={trip.isPlaying ? trip.stop : trip.play}
        startEnhancer={
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
            <path
              d={trip.isPlaying ? 'M7 7h10v10H7z' : 'M7 4.5v15l12-7.5z'}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        }
      >
        {trip.isPlaying ? 'Stop' : 'Play'}
      </Button>
      <Button size="compact" disabled={trip.at >= trip.count - 1} onClick={trip.next}>
        Next
      </Button>
      <Button kind="tertiary" size="compact" onClick={trip.leave}>
        Close
      </Button>
    </div>
  );
}
