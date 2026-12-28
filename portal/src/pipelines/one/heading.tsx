import { useState } from 'react';
import { useStyletron } from 'baseui';
import { HeadingMedium } from 'baseui/typography';

import { dataPath } from '../../data/paths';
import { isAboutData, isCleaning } from '../about-data';
import { ChangeTimeDialog } from '../new/change-time-dialog';
import { Code, INK, OnSwitch } from '../parts';
import { controlPath } from '../paths';
import { ActionButton, ActionLink } from './ui';
import { modeWords, whenWords } from './words';

import type { PipelineDetail } from '../types';

function leadOf(pipeline: PipelineDetail): string {
  const zone = pipeline.timezone;
  const mode = modeWords(pipeline);
  const limit = pipeline.finish_by ? `, must finish by ${pipeline.finish_by}` : '';
  const sentences = [mode, pipeline.schedule_text + limit];
  if (pipeline.wanted === 'paused') {
    const when = pipeline.paused_at ? ` ${whenWords(pipeline.paused_at, zone)}` : '';
    sentences.push(
      pipeline.paused_by ? `Paused by ${pipeline.paused_by}${when}` : 'Paused',
      'No run starts by itself until someone turns it on'
    );
  } else if (pipeline.next_runs.length && pipeline.wanted === 'on') {
    sentences.push(`Next run ${whenWords(pipeline.next_runs[0], zone)}`);
  }
  return sentences
    .filter(Boolean)
    .map((sentence) => `${sentence}.`)
    .join(' ');
}

/** Why a run cannot be started now, or nothing. */
function whyNotStart({ engine, ready }: PipelineDetail): string | undefined {
  if (engine.state === 'off') return 'This installation has no Airflow.';
  if (ready === 'waiting') return 'Airflow is still reading this pipeline.';
  if (ready === 'error') return 'Airflow could not read this pipeline.';
  return undefined;
}

/** Its name, whether it is on, when it runs, and the two things people do with it. */
export function Heading({ pipeline }: { pipeline: PipelineDetail }) {
  const [css] = useStyletron();
  const [isChanging, setIsChanging] = useState(false);
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: '14px',
        marginBottom: '16px',
      })}
    >
      <div className={css({ minWidth: 0, maxWidth: '100%' })}>
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '4px 16px',
          })}
        >
          <HeadingMedium as="h1" margin={0} className={css({ overflowWrap: 'anywhere' })}>
            {pipeline.name}
          </HeadingMedium>
          <OnSwitch pipeline={pipeline} inline />
        </div>
        <p
          className={css({
            margin: '6px 0 0',
            fontSize: '15px',
            lineHeight: '22px',
            color: INK.soft,
          })}
        >
          {leadOf(pipeline)} <Code>{pipeline.engine_id}</Code>
        </p>
      </div>
      {pipeline.role !== 'viewer' && (
        <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '10px' })}>
          {isAboutData(pipeline.blocks) ? (
            <ActionLink isMain={isCleaning(pipeline.blocks)} to={dataPath(pipeline.project)}>
              Open Data
            </ActionLink>
          ) : (
            <ActionButton onClick={() => setIsChanging(true)}>Change time</ActionButton>
          )}
          {!isCleaning(pipeline.blocks) && (
            <ActionLink
              isMain
              to={controlPath(pipeline.project, pipeline.key, { do: 'start' })}
              why={whyNotStart(pipeline)}
            >
              Start a run
            </ActionLink>
          )}
        </div>
      )}
      {isChanging && <ChangeTimeDialog pipeline={pipeline} onClose={() => setIsChanging(false)} />}
    </div>
  );
}
