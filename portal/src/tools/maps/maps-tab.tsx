import { Suspense, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { HeadingXSmall, ParagraphMedium } from 'baseui/typography';
import { useSearchParams } from 'react-router-dom';

import { useModels, usePlaces, useToolChanges, useTools } from '../../api/hooks';
import { FormDialog } from '../../components/form-dialog';
import { EmptyState, Loaded, Loading, Problem } from '../../components/layout';
import { ShareButton } from '../../sharing/share-button';
import { MapDialog } from './map-dialog';
import { PickOne, StepSlider, Switch } from './map-filters';
import { MAP_KINDS } from './map-kinds';
import { CHOSEN_COLOR } from './marks';
import { finding, mainVersion, stepWord, versionName } from './places';
import { DIFFERENCE, useMapView, versionId } from './use-map-view';

import type { Model, Places, Project, Tool } from '../../api/types';
import type { Choice } from './map-filters';

type Entry = { model: Model; places: Places };
type Dialog = 'add' | 'change' | 'remove';

/** The maps of a project: the ones its people added, and the button to add another. */
export function MapsTab({ project }: { project: Project }) {
  const tools = useTools(project.key);
  return <Loaded query={tools}>{(all) => <Maps project={project} tools={all} />}</Loaded>;
}

function Maps({ project, tools }: { project: Project; tools: Tool[] }) {
  const [css, theme] = useStyletron();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog>();
  const { add, change, remove } = useToolChanges(project.key);
  const canEdit = project.role !== 'viewer';
  const tool = tools.find((t) => String(t.id) === params.get('map')) ?? tools[0];

  // The month, the KPI, the version and the state stay when people open another map.
  const open = (id: number | undefined) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id === undefined) next.delete('map');
        else next.set('map', String(id));
        return next;
      },
      { replace: true }
    );
  const show = (next: Dialog) => {
    [add, change, remove].forEach((m) => m.reset());
    setDialog(next);
  };
  const close = () => setDialog(undefined);

  const addButton = canEdit && (
    <Button
      size="compact"
      onClick={() => show('add')}
      startEnhancer={
        <svg aria-hidden width="14" height="14" viewBox="0 0 14 14">
          <path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      }
    >
      Add a map
    </Button>
  );

  return (
    <>
      {tool ? (
        <>
          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '18px',
            })}
          >
            <nav
              aria-label="Maps of this project"
              className={css({ display: 'flex', flexWrap: 'wrap', gap: '10px' })}
            >
              {tools.map((t) => {
                const isOn = t.id === tool.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-current={isOn ? 'page' : undefined}
                    onClick={() => open(t.id)}
                    className={css({
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '10px',
                      minHeight: '44px',
                      padding: '4px 16px 4px 5px',
                      borderWidth: 0,
                      borderRadius: '12px',
                      cursor: 'pointer',
                      ...theme.typography.LabelSmall,
                      fontWeight: isOn ? 700 : 500,
                      color: theme.colors.contentPrimary,
                      backgroundColor: theme.colors.backgroundPrimary,
                      boxShadow: `inset 0 0 0 ${isOn ? `2px ${CHOSEN_COLOR}` : '1px #BCD2D9'}`,
                      ':hover': { boxShadow: `inset 0 0 0 2px ${CHOSEN_COLOR}` },
                      ':focus-visible': {
                        outline: `3px solid ${CHOSEN_COLOR}`,
                        outlineOffset: '2px',
                      },
                    })}
                  >
                    <img
                      src={MAP_KINDS[t.kind].picture}
                      alt=""
                      width="56"
                      height="34"
                      className={css({ borderRadius: '8px', objectFit: 'cover' })}
                    />
                    {t.name}
                  </button>
                );
              })}
            </nav>
            {addButton}
            {canEdit && (
              <span className={css({ display: 'inline-flex', marginLeft: 'auto' })}>
                <Button size="compact" kind="tertiary" onClick={() => show('change')}>
                  Change this map
                </Button>
                <Button size="compact" kind="tertiary" onClick={() => show('remove')}>
                  Remove
                </Button>
              </span>
            )}
          </div>
          <LoadPlaces project={project} tool={tool} />
        </>
      ) : (
        <EmptyState title="No maps yet" action={addButton || undefined}>
          Add a map to see where a model works well and where it does not.
        </EmptyState>
      )}

      {dialog === 'add' && (
        <MapDialog
          isSaving={add.isPending}
          error={add.error}
          onSave={(choice) =>
            add.mutate(choice, {
              onSuccess: (added) => {
                open(added.id);
                close();
              },
            })
          }
          onClose={close}
        />
      )}
      {dialog === 'change' && tool && (
        <MapDialog
          tool={tool}
          isSaving={change.isPending}
          error={change.error}
          onSave={(choice) => change.mutate({ id: tool.id, ...choice }, { onSuccess: close })}
          onClose={close}
        />
      )}
      {dialog === 'remove' && tool && (
        <FormDialog
          title={`Remove “${tool.name}”?`}
          submitLabel="Remove map"
          isSaving={remove.isPending}
          error={remove.error}
          onSubmit={() =>
            remove.mutate(tool.id, {
              onSuccess: () => {
                open(undefined);
                close();
              },
            })
          }
          onClose={close}
        >
          {tool.settings.areas.length
            ? 'The map and the areas saved in it go away for everyone in the project. The evaluations stay.'
            : 'The map goes away for everyone in the project. The evaluations stay.'}
        </FormDialog>
      )}
    </>
  );
}

/** One map of a project, with the places of its models. */
export function LoadPlaces({ project, tool }: { project: Project; tool: Tool }) {
  const models = useModels(project.key);
  return (
    <Loaded query={models}>
      {(loaded) => <LoadedPlaces project={project} tool={tool} models={loaded} />}
    </Loaded>
  );
}

function LoadedPlaces(props: { project: Project; tool: Tool; models: Model[] }) {
  const { project, tool, models } = props;
  const [params, setParams] = useSearchParams();
  const results = usePlaces(
    project.key,
    models.map((m) => m.key)
  );
  if (results.some((r) => r.isPending)) return <Loading />;

  const entries: Entry[] = results.flatMap(({ data }, i) => {
    const evaluations = data?.evaluations.filter((e) => e.regions.length) ?? [];
    return data && evaluations.length
      ? [{ model: models[i], places: { ...data, evaluations } }]
      : [];
  });
  const failed = results.find((r) => r.error);
  if (!entries.length && failed) return <Problem error={failed.error} />;
  if (!entries.length) {
    return (
      <EmptyState title="No places to show yet">
        The maps show the KPIs of a model in each place of Mexico. When you start an evaluation,
        choose the columns with the latitude and the longitude, or the one with the two-digit state
        code (01 to 32). The places then appear here.
      </EmptyState>
    );
  }
  const entry = entries.find((e) => e.model.key === params.get('model')) ?? entries[0];
  return (
    <MapOfModel
      key={entry.model.key}
      project={project}
      tool={tool}
      entry={entry}
      models={entries.map((e) => ({ id: e.model.key, label: e.model.name }))}
      onModel={(model) => setParams({ tab: 'map', map: String(tool.id), model }, { replace: true })}
    />
  );
}

/** The sentence and the controls that all maps share, and the map itself. */
function MapOfModel(props: {
  project: Project;
  tool: Tool;
  entry: Entry;
  models: Choice[];
  onModel: (key: string) => void;
}) {
  const [css] = useStyletron();
  const { project, tool } = props;
  const { model, places } = props.entry;
  const view = useMapView(model, places);
  const { steps, step, shown, measure, versions, difference } = view;
  const inProduction = model.versions.find((v) => v.stage === 'production')?.version;
  const { Component, isWithoutKpi } = MAP_KINDS[tool.kind];

  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '18px' })}>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px 24px',
        })}
      >
        <div className={css({ flex: '1 1 320px' })}>
          <HeadingXSmall as="h2" margin={0}>
            {model.name}
          </HeadingXSmall>
          <ParagraphMedium
            marginTop="scale100"
            marginBottom={0}
            aria-live={view.isPlaying ? 'off' : 'polite'}
          >
            {finding(step, shown, measure)}
          </ParagraphMedium>
        </div>
        <ShareButton
          label="Share this map"
          project={project}
          what={{
            kind: 'map',
            id: tool.id,
            model: model.key,
            name: tool.name,
            about: model.name,
            // They start where the owner is now, and can move to the others.
            view: {
              month: step.key,
              kpi: measure.name,
              version: shown.kind === 'difference' ? DIFFERENCE : versionId(shown.version),
              ...(view.picked && { state: view.picked }),
            },
          }}
        />
      </div>

      <div
        className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: '14px 24px' })}
      >
        {props.models.length > 1 && (
          <PickOne
            id="map-model"
            label="Model"
            options={props.models}
            value={model.key}
            onPick={props.onModel}
          />
        )}
        <StepSlider
          word={stepWord(steps)}
          steps={steps}
          index={view.index}
          isPlaying={view.isPlaying}
          onPlay={view.play}
          onMove={view.moveTo}
        />
        {!isWithoutKpi && (
          <PickOne
            id="map-kpi"
            label="Show"
            options={view.measures.map((m) => ({ id: m.name, label: m.label }))}
            value={measure.name}
            onPick={(kpi) => view.change({ kpi })}
          />
        )}
        {versions.length > 1 && (
          <Switch
            id="map-version"
            label="Version"
            options={[
              ...versions.map((v) => ({
                id: versionId(v),
                label: `${versionName(v)}${v !== null && v === inProduction ? ', in production' : ''}`,
              })),
              ...(difference && !isWithoutKpi ? [{ id: DIFFERENCE, label: 'Difference' }] : []),
            ]}
            value={
              shown.kind === 'difference' && !isWithoutKpi
                ? DIFFERENCE
                : versionId(mainVersion(shown))
            }
            onPick={(version) => view.change({ version })}
          />
        )}
      </div>

      <Suspense fallback={<Loading />}>
        {/* Another map starts from its own beginning, also when it is of the same kind. */}
        <Component key={tool.id} project={project} tool={tool} view={view} />
      </Suspense>
    </div>
  );
}
