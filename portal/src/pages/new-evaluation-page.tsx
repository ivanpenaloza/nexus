import { useMemo, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Select } from 'baseui/select';
import { ParagraphSmall } from 'baseui/typography';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useCatalog, useModels, useProject, useStartEvaluation, useUploadFile } from '../api/hooks';
import { formatCount } from '../components/format';
import { Loaded, PageHeader, Panel, Problem, Section } from '../components/layout';
import { Trail } from '../shell/trail';
import { useProjectKey } from './use-project-key';

import type { Check, Model, ModelType, Upload } from '../api/types';

type Option = { id: string; label: string };
const MULTI_ROLES = ['hover'];
const ROLE_LABELS: Record<string, string> = {
  color: 'Colour the map by',
  hover: 'Details shown on click',
  id: 'Record identifier',
  region: 'State code',
};
const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;
const OPERATORS: Option[] = [
  { id: '>=', label: 'at least' },
  { id: '<=', label: 'at most' },
];

/** Guesses the column of a role from its name, so most files need no manual mapping. */
function guess(role: string, upload: Upload): string | undefined {
  const hints: Record<string, string[]> = {
    prediction: ['prediction', 'predicted', 'score', 'prob', 'pd'],
    target: ['target', 'label', 'actual', 'observed', 'default', 'outcome'],
    latitude: ['latitude', 'lat'],
    longitude: ['longitude', 'lng', 'lon', 'long'],
    region: ['state_code', 'region_code', 'cve_ent'],
    id: ['id'],
  };
  const names = upload.columns.map((c) => c.name);
  for (const hint of hints[role] ?? []) {
    const found =
      names.find((n) => n.toLowerCase() === hint) ??
      names.find((n) => n.toLowerCase().includes(hint));
    if (found) return found;
  }
  return undefined;
}

export function NewEvaluationPage() {
  const projectKey = useProjectKey();
  const project = useProject(projectKey);
  const models = useModels(projectKey);
  const catalog = useCatalog();
  return (
    <>
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}?tab=evaluations` },
          { label: 'New evaluation' },
        ]}
      />
      <PageHeader
        title="New evaluation"
        lead="Measure a model on a file of scored records: one row per record, with the model's prediction and what really happened."
      />
      <Loaded query={models}>
        {(loadedModels) => (
          <Loaded query={catalog}>
            {(types) => <Steps project={projectKey} models={loadedModels} catalog={types} />}
          </Loaded>
        )}
      </Loaded>
    </>
  );
}

function Steps(props: { project: string; models: Model[]; catalog: ModelType[] }) {
  const { project, models, catalog } = props;
  const [css, theme] = useStyletron();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const upload = useUploadFile(project);
  const start = useStartEvaluation(project);

  const [modelKey, setModelKey] = useState(params.get('model') ?? models[0]?.key);
  const [version, setVersion] = useState<number>();
  const [name, setName] = useState('');
  const [mapping, setMapping] = useState<Record<string, string | string[]>>({});
  const [segments, setSegments] = useState<string[]>([]);
  const [dataFrom, setDataFrom] = useState('');
  const [dataTo, setDataTo] = useState('');
  const [threshold, setThreshold] = useState('0.5');
  const [checks, setChecks] = useState<{ kpi: string; operator: string; threshold: string }[]>([]);

  const model = models.find((m) => m.key === modelKey);
  const type = catalog.find((t) => t.name === model?.model_type);
  const file = upload.data;
  const chosenVersion = version ?? model?.versions[model.versions.length - 1]?.version;

  const columnOptions: Option[] = useMemo(
    () => (file?.columns ?? []).map((c) => ({ id: c.name, label: c.name })),
    [file]
  );
  const segmentOptions: Option[] = useMemo(
    () =>
      (file?.columns ?? [])
        .filter((c) => c.distinct >= 2 && c.distinct <= 25)
        .map((c) => ({ id: c.name, label: `${c.name} (${c.distinct} values)` })),
    [file]
  );

  const handleFile = (chosen: File | undefined) => {
    if (!chosen || !type) return;
    upload.mutate(chosen, {
      onSuccess: (uploaded) => {
        const guessed: Record<string, string> = {};
        for (const role of [...Object.keys(type.roles), ...Object.keys(type.optional_roles)]) {
          const column = guess(role, uploaded);
          if (column) guessed[role] = column;
        }
        setMapping(guessed);
        setSegments([]);
        if (!name) setName(chosen.name.replace(/\.[^.]+$/, ''));
      },
    });
  };

  const missing = type ? Object.keys(type.roles).filter((role) => !mapping[role]) : [];
  const hasMap = Boolean(mapping.latitude && mapping.longitude);
  const areDatesReversed = Boolean(dataFrom && dataTo && dataFrom > dataTo);
  const canStart = Boolean(
    model && file && name.trim() && missing.length === 0 && !areDatesReversed
  );

  const handleStart = () => {
    if (!model || !file) return;
    const parsedChecks: Check[] = checks
      .filter((c) => c.kpi && c.threshold.trim() !== '' && !Number.isNaN(Number(c.threshold)))
      .map((c) => ({
        kpi: c.kpi,
        operator: c.operator as Check['operator'],
        threshold: Number(c.threshold),
      }));
    start.mutate(
      {
        name: name.trim(),
        model: model.key,
        version: chosenVersion ?? null,
        upload_id: file.id,
        columns: mapping,
        options: model.model_type === 'binary' ? { threshold: Number(threshold) || 0.5 } : {},
        segments,
        checks: parsedChecks,
        data_from: dataFrom || null,
        data_to: dataTo || null,
      },
      { onSuccess: (created) => navigate(`/p/${project}/evaluations/${created.id}`) }
    );
  };

  const modelOptions = models.map((m) => ({ id: m.key, label: m.name }));
  const versionOptions = (model?.versions ?? []).map((v) => ({
    id: String(v.version),
    label: `v${v.version} (${v.stage})`,
  }));
  const kpiOptions = (type?.kpis ?? []).map((k) => ({ id: k.name, label: k.label }));
  const grid = css({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
    columnGap: theme.sizing.scale700,
  });

  const roleField = (role: string, meaning: string, required: boolean) => {
    const multi = MULTI_ROLES.includes(role);
    const value = mapping[role];
    const selected = columnOptions.filter((o) =>
      Array.isArray(value) ? value.includes(o.id) : o.id === value
    );
    return (
      <div key={role}>
        <FormControl
          label={`${ROLE_LABELS[role] ?? sentence(role)}${required ? '' : ' (optional)'}`}
          caption={`${sentence(meaning)}.`}
        >
          <Select
            id={`role-${role}`}
            options={columnOptions}
            value={selected}
            multi={multi}
            clearable={!required}
            placeholder="Choose a column"
            onChange={({ value: next }) =>
              setMapping((current) => {
                const updated = { ...current };
                const ids = next.map((o) => String(o.id));
                if (!ids.length) delete updated[role];
                else updated[role] = multi ? ids : ids[0];
                return updated;
              })
            }
          />
        </FormControl>
      </div>
    );
  };

  return (
    <>
      <Section title="1. Model">
        <Panel>
          <div className={grid}>
            <div>
              <FormControl label="Model">
                <Select
                  id="evaluation-model"
                  options={modelOptions}
                  value={modelOptions.filter((o) => o.id === modelKey)}
                  onChange={({ value }) => {
                    setModelKey(value[0]?.id as string);
                    setVersion(undefined);
                    setMapping({});
                    upload.reset();
                  }}
                  clearable={false}
                />
              </FormControl>
            </div>
            <div>
              <FormControl label="Version">
                <Select
                  id="evaluation-version"
                  options={versionOptions}
                  value={versionOptions.filter((o) => o.id === String(chosenVersion))}
                  onChange={({ value }) => setVersion(Number(value[0]?.id))}
                  clearable={false}
                  searchable={false}
                />
              </FormControl>
            </div>
          </div>
          {type && (
            <ParagraphSmall color="contentSecondary" margin={0}>
              {type.label}. It gets: {type.kpis.map((k) => k.label).join(', ')}.
            </ParagraphSmall>
          )}
        </Panel>
      </Section>

      <Section
        title="2. Scored records"
        lead="A .csv or .parquet file of up to 200 MB. The file stays inside Nexus."
      >
        <Panel>
          <input
            id="evaluation-file"
            type="file"
            accept=".csv,.parquet"
            aria-label="File of scored records"
            disabled={!type || upload.isPending}
            onChange={(event) => handleFile(event.currentTarget.files?.[0])}
          />
          {upload.isPending && <ParagraphSmall>Reading the file…</ParagraphSmall>}
          {upload.error ? <Problem error={upload.error} /> : null}
          {file && (
            <ParagraphSmall color="contentSecondary" marginBottom={0}>
              {file.filename}: {formatCount(file.rows)} rows, {file.columns.length} columns.
            </ParagraphSmall>
          )}
        </Panel>
      </Section>

      {file && type && (
        <>
          <Section
            title="3. Columns"
            lead="Say which column is which. Nexus has guessed from the column names; check the guesses."
          >
            <Panel>
              <div className={grid}>
                {Object.entries(type.roles).map(([role, meaning]) =>
                  roleField(role, meaning, true)
                )}
                {Object.entries(type.optional_roles).map(([role, meaning]) =>
                  roleField(role, meaning, false)
                )}
              </div>
              <ParagraphSmall color="contentSecondary" margin={0}>
                {hasMap
                  ? 'The report will include a map of the records.'
                  : 'Choose a latitude and a longitude column to get a map of the records.'}
                {'region' in type.optional_roles &&
                  (mapping.region
                    ? ' The project map will show this evaluation by state.'
                    : ' Choose the state code column to see this evaluation on the project map.')}
              </ParagraphSmall>
            </Panel>
          </Section>

          <Section title="4. Options">
            <Panel>
              <div className={grid}>
                <div>
                  <FormControl label="Name of this evaluation">
                    <Input
                      id="evaluation-name"
                      value={name}
                      onChange={(event) => setName(event.currentTarget.value)}
                      placeholder="e.g. March 2027 portfolio"
                    />
                  </FormControl>
                </div>
                <div>
                  <FormControl
                    label="Records from (optional)"
                    caption="The first day of the records. The map by state puts evaluations in order by it."
                  >
                    <Input
                      id="evaluation-data-from"
                      type="date"
                      value={dataFrom}
                      onChange={(event) => setDataFrom(event.currentTarget.value)}
                    />
                  </FormControl>
                </div>
                <div>
                  <FormControl
                    label="Records to (optional)"
                    caption="The last day of the records."
                    error={areDatesReversed ? 'This day is before the first day.' : undefined}
                  >
                    <Input
                      id="evaluation-data-to"
                      type="date"
                      value={dataTo}
                      onChange={(event) => setDataTo(event.currentTarget.value)}
                    />
                  </FormControl>
                </div>
                {model?.model_type === 'binary' && (
                  <div>
                    <FormControl
                      label="Decision threshold"
                      caption="Scores at or above it count as predicted 1."
                    >
                      <Input
                        id="evaluation-threshold"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={threshold}
                        onChange={(event) => setThreshold(event.currentTarget.value)}
                      />
                    </FormControl>
                  </div>
                )}
                <div>
                  <FormControl
                    label="Split the KPIs by (optional)"
                    caption="Columns with 2 to 25 different values."
                  >
                    <Select
                      id="evaluation-segments"
                      options={segmentOptions}
                      value={segmentOptions.filter((o) => segments.includes(o.id))}
                      onChange={({ value }) => setSegments(value.map((o) => String(o.id)))}
                      multi
                      placeholder="e.g. region"
                    />
                  </FormControl>
                </div>
              </div>

              <FormControl
                label="Thresholds (optional)"
                caption="The report says whether each one is met, for example KS at least 0.3."
              >
                <>
                  {checks.map((check, index) => (
                    <div
                      key={index}
                      className={css({
                        display: 'grid',
                        gridTemplateColumns: '2fr 1fr 1fr auto',
                        gap: theme.sizing.scale300,
                        marginBottom: theme.sizing.scale300,
                      })}
                    >
                      <Select
                        aria-label={`KPI of threshold ${index + 1}`}
                        options={kpiOptions}
                        value={kpiOptions.filter((o) => o.id === check.kpi)}
                        onChange={({ value }) =>
                          setChecks((all) =>
                            all.map((c, i) =>
                              i === index ? { ...c, kpi: String(value[0]?.id ?? '') } : c
                            )
                          )
                        }
                        clearable={false}
                        placeholder="KPI"
                      />
                      <Select
                        aria-label={`Comparison of threshold ${index + 1}`}
                        options={OPERATORS}
                        value={OPERATORS.filter((o) => o.id === check.operator)}
                        onChange={({ value }) =>
                          setChecks((all) =>
                            all.map((c, i) =>
                              i === index ? { ...c, operator: String(value[0]?.id ?? '>=') } : c
                            )
                          )
                        }
                        clearable={false}
                        searchable={false}
                      />
                      <Input
                        aria-label={`Value of threshold ${index + 1}`}
                        type="number"
                        step="any"
                        value={check.threshold}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setChecks((all) =>
                            all.map((c, i) => (i === index ? { ...c, threshold: value } : c))
                          );
                        }}
                        placeholder="e.g. 0.3"
                      />
                      <Button
                        type="button"
                        kind="tertiary"
                        onClick={() => setChecks((all) => all.filter((_, i) => i !== index))}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    kind="secondary"
                    size="compact"
                    onClick={() =>
                      setChecks((all) => [...all, { kpi: '', operator: '>=', threshold: '' }])
                    }
                  >
                    Add threshold
                  </Button>
                </>
              </FormControl>
            </Panel>
          </Section>

          <div className={css({ marginTop: theme.sizing.scale800 })}>
            {start.error ? <Problem error={start.error} /> : null}
            <Button onClick={handleStart} disabled={!canStart} isLoading={start.isPending}>
              Run evaluation
            </Button>
            {missing.length > 0 && (
              <ParagraphSmall color="contentSecondary">
                Choose a column for: {missing.join(', ')}.
              </ParagraphSmall>
            )}
          </div>
        </>
      )}
    </>
  );
}
