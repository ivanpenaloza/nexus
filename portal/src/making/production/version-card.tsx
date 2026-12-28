import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useQueryClient } from '@tanstack/react-query';

import { useMembers, useSetStage } from '../../api/hooks';
import { formatCount, formatPeriod } from '../../components/format';
import { Loaded, Problem } from '../../components/layout';
import { StageTag } from '../../components/tags';
import { TextLink } from '../../components/text-link';
import { INPUT } from '../../pipelines/control/ui';
import { INK, LINE } from '../../pipelines/parts';
import { dayAndClock, withinSentence } from '../../pipelines/time';
import { useAskForProduction } from '../hooks';
import { modelPath } from '../paths';
import { Asking, Box, Note, Row } from './bits';
import { isBack, kpisInLine } from './words';

import type { Role } from '../../api/types';
import type { Production, ProductionVersion } from '../types';

const MOST_AT_FIRST = 4;

type Place = { project: string; model: string; role: Role };

/** The version that gives the scores, and the ones that could take its place. */
export function VersionCard(props: Place & { production: Production }) {
  const { production, ...place } = props;
  const { live, versions } = production;
  const current = versions.find((version) => version.version === live);
  const others = versions.filter((version) => version !== current);
  return (
    <Box
      title={
        <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 22, lineHeight: '30px' }}>
            {current ? `Version ${current.version}` : 'No version in production'}
          </span>
          {current && <StageTag stage="production" />}
        </span>
      }
    >
      {current ? (
        <Facts project={place.project} model={place.model} version={current} />
      ) : (
        <Note>Nobody gets a score from this model until one of its versions is in production.</Note>
      )}
      {others.length > 0 && <Others {...place} live={live} versions={others} />}
    </Box>
  );
}

function Facts(props: { project: string; model: string; version: ProductionVersion }) {
  const [css] = useStyletron();
  const { learned, notes } = props.version;
  const facts = [
    {
      name: 'Trained with',
      value: learned
        ? `${formatPeriod(...learned.days)}, ${formatCount(learned.rows)} records`
        : 'Nobody wrote it down',
    },
    ...(learned ? [{ name: 'Features', value: String(learned.features) }] : []),
    {
      name: 'Stored in',
      value: <TextLink to={modelPath(props.project, props.model)}>Versions of the model</TextLink>,
    },
    ...(notes ? [{ name: 'Notes', value: notes }] : []),
  ];
  return (
    <dl
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(96px, 26%) minmax(0, 1fr)',
        gap: '6px 16px',
        margin: 0,
        fontSize: '15px',
        lineHeight: '22px',
      })}
    >
      {facts.map(({ name, value }) => (
        <div key={name} className={css({ display: 'contents' })}>
          <dt className={css({ color: INK.soft })}>{name}</dt>
          <dd
            className={css({
              margin: 0,
              fontWeight: name === 'Notes' ? 400 : 600,
              color: INK.strong,
              overflowWrap: 'anywhere',
            })}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Others(props: Place & { live: number | null; versions: ProductionVersion[] }) {
  const [css] = useStyletron();
  const { versions, ...rest } = props;
  const [asked, setAsked] = useState<number>();
  const [showsAll, setShowsAll] = useState(false);
  const shown = showsAll ? versions : versions.slice(0, MOST_AT_FIRST);
  return (
    <div>
      <h3 className={css({ margin: 0, fontSize: '14px', fontWeight: 600, color: INK.soft })}>
        {props.live === null ? 'Versions' : 'Other versions'}
      </h3>
      <ul className={css({ margin: 0, padding: 0, listStyle: 'none' })}>
        {shown.map((version) => (
          <li
            key={version.version}
            className={css({
              display: 'grid',
              gap: '10px',
              padding: '12px 0',
              borderBottom: `1px solid ${LINE}`,
              ':last-child': { borderBottomWidth: 0, paddingBottom: 0 },
            })}
          >
            <Other
              {...rest}
              version={version}
              isAsked={asked === version.version}
              onAsk={() => setAsked(version.version)}
              onClose={() => setAsked(undefined)}
            />
          </li>
        ))}
      </ul>
      {versions.length > shown.length && (
        <Button kind="tertiary" size="compact" onClick={() => setShowsAll(true)}>
          Show all {versions.length}
        </Button>
      )}
    </div>
  );
}

type OtherProps = Place & {
  live: number | null;
  version: ProductionVersion;
  isAsked: boolean;
  onAsk: () => void;
  onClose: () => void;
};

/** One version that is not in use: owners change to it, and editors ask an owner. */
function Other(props: OtherProps) {
  const { version, role, isAsked, onAsk } = props;
  const { version: number, asked } = version;
  const results = kpisInLine(version);
  const change = isBack(version)
    ? `Go back to version ${number}`
    : `Put version ${number} in production`;
  return (
    <>
      <Row>
        <span style={{ flex: '1 1 180px', minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, color: INK.strong }}>
            <strong>Version {number}</strong>
            <StageTag stage={version.stage} />
          </span>
          <Note>{results ? `${results} on test data` : 'Not evaluated yet'}</Note>
        </span>
        {role !== 'viewer' && !isAsked && (
          <Button kind="secondary" size="compact" onClick={onAsk}>
            {role === 'owner' ? change : `Ask for version ${number} in production`}
          </Button>
        )}
      </Row>
      {asked && (
        <Note>
          {asked.by} asked {asked.of} to put it in production,{' '}
          {withinSentence(dayAndClock(asked.at))}.
        </Note>
      )}
      {isAsked &&
        (role === 'owner' ? <Change {...props} change={change} /> : <AskOwner {...props} />)}
    </>
  );
}

function Change(props: OtherProps & { change: string }) {
  const { project, model, version, change } = props;
  const client = useQueryClient();
  const setStage = useSetStage(project, model);
  const yes = () =>
    setStage.mutate(
      { version: version.version, stage: 'production' },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: ['making', project] });
          props.onClose();
        },
      }
    );
  return (
    <Asking label={change}>
      <strong>{change}? From now on it gives the scores.</strong>
      {props.live !== null && (
        <span>Version {props.live} is kept as retired, and you can go back to it.</span>
      )}
      {!version.evaluation && <span>Nobody has measured this version on test data yet.</span>}
      {setStage.error ? <Problem error={setStage.error} /> : null}
      <Row>
        <Button size="compact" isLoading={setStage.isPending} onClick={yes}>
          Yes, change it
        </Button>
        <Button kind="tertiary" size="compact" onClick={props.onClose}>
          Cancel
        </Button>
      </Row>
    </Asking>
  );
}

function AskOwner(props: OtherProps) {
  const { project, model, version } = props;
  const [css] = useStyletron();
  const members = useMembers(project);
  const ask = useAskForProduction(project, model);
  const [chosen, setChosen] = useState<string>();
  const label = `Ask for version ${version.version}`;
  return (
    <Asking label={label}>
      <span>Only an owner of the project can put a version in production.</span>
      <Loaded query={members}>
        {(all) => {
          const owners = all.filter((member) => member.role === 'owner');
          const owner = chosen ?? owners[0]?.email;
          return (
            <>
              <label className={css({ display: 'grid', gap: '6px', fontWeight: 600 })}>
                Owner
                <select
                  className={css({ ...INPUT, width: '100%' })}
                  value={owner}
                  onChange={(event) => setChosen(event.currentTarget.value)}
                >
                  {owners.map(({ email }) => (
                    <option key={email}>{email}</option>
                  ))}
                </select>
              </label>
              {ask.error ? <Problem error={ask.error} /> : null}
              <Row>
                <Button
                  size="compact"
                  isLoading={ask.isPending}
                  disabled={!owner}
                  onClick={() =>
                    ask.mutate({ version: version.version, owner }, { onSuccess: props.onClose })
                  }
                >
                  Ask
                </Button>
                <Button kind="tertiary" size="compact" onClick={props.onClose}>
                  Cancel
                </Button>
              </Row>
            </>
          );
        }}
      </Loaded>
    </Asking>
  );
}
