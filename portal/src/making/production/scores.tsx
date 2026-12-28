import { useId, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { formatCount, formatKpi, formatPeriod } from '../../components/format';
import { Problem } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { INPUT } from '../../pipelines/control/ui';
import { MarkedWord } from '../../pipelines/marks';
import { Code, INK, LINE, Segments } from '../../pipelines/parts';
import { pipelinePath } from '../../pipelines/paths';
import { dayAndClock, lasted, withinSentence } from '../../pipelines/time';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { useScoreCustomer, useScoreNow, useSomeCustomer } from '../hooks';
import { Box, Note, Row, Said } from './bits';

import type { FormEvent } from 'react';
import type { MarkName } from '../../pipelines/marks';
import type { Production, Scoring } from '../types';

const MOST_SCORINGS = 5;

type Props = { project: string; model: string; canEdit: boolean; production: Production };

/** The two ways to get a score: all the customers at once, or one that a system asks for. */
export function Scores(props: Props) {
  const [way, setWay] = useState<'all' | 'one'>('all');
  return (
    <Box title="How a customer gets a score">
      <div>
        <Segments
          label="Way"
          options={[
            { id: 'all', label: dailyOf(props.production) ? 'Every day' : 'All customers' },
            { id: 'one', label: 'One customer, with the API' },
          ]}
          value={way}
          onChange={setWay}
        />
      </div>
      {way === 'all' ? <Everyone {...props} /> : <OneCustomer {...props} />}
    </Box>
  );
}

/** The pipeline that scores every day. A version of the editor is not for it. */
const dailyOf = ({ pipeline, scores_by_itself: isDone, stopped }: Production) =>
  isDone || stopped ? null : pipeline;

/** Says when the scores do not come from the version in production. */
function WhichVersion({ production }: { production: Production }) {
  const { can_score: version, live } = production;
  if (version === null || version === live) return null;
  return <Note>Here you can score with version {version}, which is not in production.</Note>;
}

function Everyone({ project, model, canEdit, production }: Props) {
  const [css] = useStyletron();
  const { live, scorings, can_score: version, no_score: why } = production;
  const pipeline = dailyOf(production);
  const score = useScoreNow(project, model);
  const isGoing = scorings.some(({ state }) => state === 'waiting' || state === 'running');
  const steps = [
    ['New customers arrive', 'In the files of the data pipeline'],
    ['Nexus reads their features', 'From the feature store, as in the training'],
    [
      'The model gives each one a score',
      (live ?? version) === null ? 'The version in production' : `Version ${live ?? version}`,
    ],
    ['The scores are kept', 'To compare them later with what happened'],
  ];
  return (
    <>
      <ol
        className={css({ display: 'grid', gap: '10px', margin: 0, padding: 0, listStyle: 'none' })}
      >
        {steps.map(([title, where], index) => (
          <li key={title} className={css({ display: 'flex', gap: '12px' })}>
            <span
              aria-hidden
              className={css({
                flexShrink: 0,
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                backgroundColor: NEXUS_PALETTE.teal100,
                color: NEXUS_PALETTE.teal800,
                fontSize: '14px',
                lineHeight: '28px',
                fontWeight: 700,
                textAlign: 'center',
              })}
            >
              {index + 1}
            </span>
            <span className={css({ fontSize: '15px', lineHeight: '21px' })}>
              <strong className={css({ fontWeight: 600, color: INK.strong })}>{title}</strong>
              <Note>{where}</Note>
            </span>
          </li>
        ))}
      </ol>
      {production.stopped && (
        <span role="alert" className={css({ color: '#A3003A', fontWeight: 600 })}>
          Nexus stopped scoring with version {live}. {production.stopped}
        </span>
      )}
      {production.scores_by_itself && (
        <Note>Nexus does it by itself each time that new features arrive.</Note>
      )}
      {pipeline && (
        <Note>
          <TextLink to={pipelinePath(project, pipeline.key)}>{pipeline.name}</TextLink> does it at
          its own times, by itself.
        </Note>
      )}
      {version === null ? (
        why && why !== production.stopped && <Note>{why}</Note>
      ) : (
        <>
          <WhichVersion production={production} />
          {canEdit && (
            <div>
              <Button
                kind="secondary"
                isLoading={score.isPending}
                disabled={isGoing}
                onClick={() => score.mutate({ version })}
              >
                {isGoing
                  ? 'Scoring…'
                  : version === live
                    ? 'Score all customers now'
                    : `Score all customers with version ${version}`}
              </Button>
            </div>
          )}
          {score.error ? <Problem error={score.error} /> : null}
        </>
      )}
      {scorings.length > 0 && <Scorings scorings={scorings} />}
    </>
  );
}

const STATES: Record<Scoring['state'], MarkName> = {
  waiting: 'waiting',
  running: 'running',
  finished: 'finished',
  failed: 'failed',
};

function Scorings({ scorings }: { scorings: Scoring[] }) {
  const [css] = useStyletron();
  return (
    <div>
      <h3 className={css({ margin: 0, fontSize: '14px', fontWeight: 600, color: INK.soft })}>
        Last times
      </h3>
      <ul aria-label="Last times" className={css({ margin: 0, padding: 0, listStyle: 'none' })}>
        {scorings.slice(0, MOST_SCORINGS).map((one) => (
          <li
            key={one.id}
            className={css({
              padding: '10px 0',
              borderBottom: `1px solid ${LINE}`,
              ':last-child': { borderBottomWidth: 0, paddingBottom: 0 },
              fontSize: '14px',
              lineHeight: '20px',
            })}
          >
            <Row>
              <MarkedWord name={STATES[one.state]} />
              <span>
                Version {one.version}
                {one.rows !== null && `, ${formatCount(one.rows)} customers`}
                {one.day && ` as they were on ${formatPeriod(one.day, one.day)}`}
              </span>
            </Row>
            {one.average !== null && <div>Average score {formatKpi(one.average, 'ratio')}</div>}
            {one.problem && <div className={css({ color: '#8A0031' })}>{one.problem}</div>}
            {one.address && (
              <div className={css({ overflowWrap: 'anywhere' })}>
                <Code>{one.address}</Code>
              </div>
            )}
            <Note>
              {one.by && `${one.by}, `}
              {one.by ? withinSentence(dayAndClock(one.created_at)) : dayAndClock(one.created_at)}
            </Note>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OneCustomer({ project, model, canEdit, production }: Props) {
  const [css] = useStyletron();
  const id = useId();
  const [customer, setCustomer] = useState('');
  const score = useScoreCustomer(project, model);
  const some = useSomeCustomer(project, model);
  const version = production.can_score;
  if (version === null) {
    return <Note>{production.no_score ?? 'No version can give a score to one customer yet.'}</Note>;
  }
  if (!canEdit) {
    return (
      <Note>The score of one customer is only for the editors and owners of the project.</Note>
    );
  }

  const write = (code: string) => {
    setCustomer(code);
    score.reset(); // the answer below was for another customer
  };
  const code = customer.trim();
  const ask = (event: FormEvent) => {
    event.preventDefault();
    if (code && !score.isPending) score.mutate({ customer: code, version });
  };
  const request = [
    `POST /api/projects/${project}/models/${model}/score`,
    JSON.stringify({ customer: code, version }, null, 2),
  ].join('\n');
  const problem = score.error ?? some.error;
  return (
    <>
      <WhichVersion production={production} />
      <form
        onSubmit={ask}
        className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: '10px' })}
      >
        <div className={css({ flex: '1 1 180px', minWidth: 0 })}>
          <label
            htmlFor={id}
            className={css({
              display: 'block',
              paddingBottom: '6px',
              fontSize: '14px',
              fontWeight: 600,
              color: INK.strong,
            })}
          >
            Customer
          </label>
          <input
            id={id}
            aria-describedby={`${id}-help`}
            autoComplete="off"
            spellCheck={false}
            value={customer}
            onChange={(event) => write(event.currentTarget.value)}
            className={css({ ...INPUT, width: '100%' })}
          />
        </div>
        <Button type="submit" isLoading={score.isPending} disabled={!code}>
          Ask for the score
        </Button>
      </form>
      <Row>
        <span id={`${id}-help`}>
          <Note>The code that the customer has in gold, never the real number.</Note>
        </span>
        <Button
          kind="tertiary"
          size="compact"
          isLoading={some.isPending}
          onClick={() =>
            some.mutate({ version }, { onSuccess: ({ customer: found }) => write(found) })
          }
        >
          Use one that exists
        </Button>
      </Row>
      <Said label="What is asked">{request}</Said>
      {problem ? <Problem error={problem} /> : null}
      {score.data && (
        <div role="status" className={css({ display: 'grid', gap: '14px' })}>
          <Said label="The answer">{JSON.stringify(score.data, null, 2)}</Said>
          <p className={css({ margin: 0, fontSize: '15px', lineHeight: '22px' })}>
            Version {score.data.version} gives this customer a probability of{' '}
            <strong>{formatKpi(score.data.probability, 'ratio')}</strong>, with the features of{' '}
            {formatPeriod(score.data.day, score.data.day)}. It answered in{' '}
            {score.data.seconds < 0.1 ? 'less than 0.1 s' : lasted(score.data.seconds)}.
          </p>
        </div>
      )}
    </>
  );
}
