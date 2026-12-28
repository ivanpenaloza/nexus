import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Select } from 'baseui/select';

import { useApi } from '../../api/api-context';
import { useMembers } from '../../api/hooks';
import { formatCount, formatKpi } from '../../components/format';
import { Problem } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { useAskForProduction, useMakeVersion, useProduction } from '../hooks';
import { productionPath } from '../paths';
import { PanelCard, StepList, Tile, Tiles } from './panel-parts';

import type { ReactNode } from 'react';
import type { Training, TrainingDetail } from '../types';

type Where = { project: string; model: string };

/** From a training to a version, with its results on records that the code never saw. */
export function VersionPanel(
  props: Where & {
    all: Training[];
    training: TrainingDetail | undefined;
    canEdit: boolean;
    onPick: (key: string) => void;
  }
) {
  const { project, model, all, training, canEdit } = props;
  const able = all.filter((t) => t.no_version === null || t.version !== null);
  const pick = (
    <FormControl label="From which training">
      <Select
        id="from-training"
        aria-label="From which training"
        clearable={false}
        placeholder="Choose a training"
        options={able.map((t) => ({ id: t.key, label: nameOf(t) }))}
        value={training ? [{ id: training.key, label: nameOf(training) }] : []}
        onChange={({ value }) => value[0]?.id && props.onPick(String(value[0].id))}
      />
    </FormControl>
  );
  const making = training?.making;
  const version = training?.version ?? making?.version ?? null;

  return (
    <>
      <PanelCard title={version === null ? 'Make a version' : `Version ${version}`}>
        {able.length > 0 ? pick : <Say>Train first. A version is made from a training.</Say>}
        {!training ? null : training.no_version !== null && version === null && !making ? (
          <Say>{training.no_version}</Say>
        ) : making ? (
          <StepList steps={making.steps} />
        ) : version !== null ? (
          <Say>This training is already version {version}.</Say>
        ) : !canEdit ? (
          <Say>Only editors and owners of the project can make a version.</Say>
        ) : null}
        {making?.problem && (
          <p role="alert" style={{ marginBottom: 0, color: '#8A0031' }}>
            {making.problem}
          </p>
        )}
        {training &&
          canEdit &&
          version === null &&
          training.no_version === null &&
          making?.state !== 'running' && (
            <MakeForm key={training.key} {...{ project, model, training }} isAgain={!!making} />
          )}
      </PanelCard>
      {making && making.results.length > 0 && <Results {...{ project, training, making }} />}
      {version !== null && making?.state !== 'running' && (
        <Approval {...{ project, model, version, canEdit }} />
      )}
    </>
  );
}

const nameOf = (t: Training) =>
  `${t.name}, ${t.kind.toLowerCase()}, AUC ${formatKpi(t.validation.auc, 'ratio')}`;

function Say({ children }: { children: ReactNode }) {
  return <p style={{ margin: 0, color: '#3D5C65' }}>{children}</p>;
}

function MakeForm(props: Where & { training: TrainingDetail; isAgain: boolean }) {
  const { training } = props;
  const make = useMakeVersion(props.project, props.model);
  const [notes, setNotes] = useState('');
  return (
    <form
      style={{ marginTop: props.isAgain ? 16 : 0 }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!make.isPending) make.mutate({ training: training.key, notes: notes.trim() });
      }}
    >
      <FormControl label="What changed">
        <Input
          id="version-note"
          value={notes}
          maxLength={500}
          placeholder="Smaller trees, more rounds"
          onChange={(event) => setNotes(event.currentTarget.value)}
        />
      </FormControl>
      <Button type="submit" isLoading={make.isPending}>
        {props.isAgain ? 'Try again' : 'Make the version'}
      </Button>
      {make.error ? <Problem error={make.error} /> : null}
    </form>
  );
}

function Results(props: {
  project: string;
  training: TrainingDetail;
  making: NonNullable<TrainingDetail['making']>;
}) {
  const { making, training } = props;
  const limits = making.results.filter((kpi) => kpi.limit !== null);
  const isWithin = limits.every((kpi) => kpi.passed);
  const rows = training.training_set?.rows.test;
  return (
    <PanelCard title="Results on test data">
      <p style={{ marginTop: 0, color: '#3D5C65' }}>
        {rows !== undefined &&
          `Test data: ${formatCount(rows)} records that the training never saw. `}
        {limits.length > 0 && (
          <strong style={{ color: isWithin ? '#0A6B3D' : '#8A0031' }}>
            {isWithin ? 'Within the limits' : 'Outside the limits'}
          </strong>
        )}
      </p>
      <Tiles>
        {making.results.map((kpi) => (
          <Tile
            key={kpi.name}
            name={kpi.label}
            value={formatKpi(kpi.value, kpi.unit)}
            about={kpi.limit ? `Limit: ${kpi.limit}` : 'No limit'}
            isWrong={kpi.passed === false}
          />
        ))}
      </Tiles>
      {making.evaluation !== null && (
        <p style={{ marginBottom: 0 }}>
          <TextLink to={`/p/${props.project}/evaluations/${making.evaluation}`}>
            See every KPI and chart
          </TextLink>
        </p>
      )}
    </PanelCard>
  );
}

/** Only an owner puts a version in production, so the others ask one. */
function Approval(props: Where & { version: number; canEdit: boolean }) {
  const [css] = useStyletron();
  const { project, model, version, canEdit } = props;
  const { email } = useApi();
  const members = useMembers(project);
  const production = useProduction(project, model);
  const ask = useAskForProduction(project, model);
  const [owner, setOwner] = useState<string>();

  const about = production.data?.versions.find((v) => v.version === version);
  const all = members.data?.filter((m) => m.role === 'owner').map((m) => m.email) ?? [];
  const others = all.filter((one) => one !== email);
  const chosen = owner ?? others[0];
  const link = (
    <TextLink to={productionPath(project, model)}>See version {version} in Production</TextLink>
  );

  return (
    <PanelCard title="Production">
      <div className={css({ display: 'grid', gap: '12px', justifyItems: 'start' })}>
        {production.error ? <Problem error={production.error} /> : null}
        {members.error ? <Problem error={members.error} /> : null}
        {about?.stage === 'production' ? (
          <Say>Version {version} is in production.</Say>
        ) : about?.asked ? (
          <span role="status">
            Waiting for <strong>{nameIn(about.asked.of)}</strong>. Version {version} is not in
            production yet.
          </span>
        ) : canEdit && about && chosen ? (
          <>
            <div style={{ width: '100%' }}>
              <FormControl label="Who approves it">
                <Select
                  id="approver"
                  aria-label="Who approves it"
                  clearable={false}
                  options={others.map((id) => ({ id, label: nameIn(id) }))}
                  value={[{ id: chosen, label: nameIn(chosen) }]}
                  onChange={({ value }) => value[0]?.id && setOwner(String(value[0].id))}
                />
              </FormControl>
            </div>
            <Button
              isLoading={ask.isPending}
              onClick={() => ask.mutate({ version, owner: chosen })}
            >
              Send to be approved
            </Button>
            {ask.error ? <Problem error={ask.error} /> : null}
          </>
        ) : null}
        {all.includes(email) && about && about.stage !== 'production' && (
          <Say>You are an owner, so you can also put it in production yourself.</Say>
        )}
        {link}
      </div>
    </PanelCard>
  );
}

const nameIn = (email: string) => email.split('@')[0];
