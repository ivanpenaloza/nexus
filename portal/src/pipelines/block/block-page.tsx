import { useState } from 'react';
import { useStyletron } from 'baseui';
import { useParams, useSearchParams } from 'react-router-dom';

import { EmptyState, Loaded } from '../../components/layout';
import { Trail } from '../../shell/trail';
import { isUnfinished, useBlock, useNow, usePipeline, useRun } from '../hooks';
import { Card, EngineNotice, INK, Segments } from '../parts';
import { chosenPath, pipelinePath } from '../paths';
import { BlockGrid } from './block-grid';
import { BlockTitle } from './block-title';
import { CodeTab } from './code-tab';
import { DataTab } from './data-tab';
import { DetailsTab } from './details-tab';
import { LogTab } from './log-tab';
import { Numbers } from './numbers';
import { SettingsTab } from './settings-tab';
import { Tabs } from './tabs';
import { TriesTab } from './tries-tab';
import { WhatHappened } from './what-happened';

import type { BlockDetail, PipelineDetail, RunDetail } from '../types';

type Tab = 'log' | 'data' | 'settings' | 'tries' | 'details' | 'code';

/** One block of one run: what happened, its log, its data and its settings. */
export function BlockPage() {
  const { project = '', pipeline: key = '', run = '', block = '' } = useParams();
  const number = Number(run);
  const detail = usePipeline(project, key);
  const title = detail.data?.blocks.find((one) => one.id === block)?.title ?? block;
  return (
    <>
      <Trail
        steps={[
          { label: 'Pipelines', to: '/pipelines' },
          { label: detail.data?.name ?? key, to: pipelinePath(project, key) },
          { label: `Run ${run}`, to: chosenPath(project, key, number) },
          { label: title },
        ]}
      />
      <Loaded query={detail}>
        {(data) =>
          Number.isInteger(number) && number > 0 ? (
            <Content detail={data} number={number} block={block} />
          ) : (
            <EmptyState title="No such run">Choose a run in the pipeline.</EmptyState>
          )
        }
      </Loaded>
    </>
  );
}

function Content(props: { detail: PipelineDetail; number: number; block: string }) {
  const [css] = useStyletron();
  const { detail, number, block } = props;
  const [query, setQuery] = useSearchParams();
  const asked = Number(query.get('try'));
  const attempt = Number.isInteger(asked) && asked > 0 ? asked : undefined;
  const [tab, setTab] = useState<Tab>('log');
  const data = useBlock(detail.project, detail.key, number, block, attempt);
  const run = useRun(detail.project, detail.key, number);
  const ofRun = run.data?.number === number ? run.data : undefined;
  const info = detail.blocks.find((one) => one.id === block) ?? data.data?.info;
  const chooseTry = (next: number) => setQuery({ try: String(next) }, { replace: true });

  return (
    <>
      <EngineNotice engine={detail.engine} />
      {data.data && <BlockTitle detail={detail} run={ofRun} data={data.data} />}
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: '398px minmax(0, 1fr)',
          alignItems: 'start',
          gap: '18px',
          color: INK.strong,
          '@media (max-width: 1080px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
        })}
      >
        <div className={css({ minWidth: 0, '@media (max-width: 1080px)': { order: 2 } })}>
          {info && <BlockGrid detail={detail} run={number} block={info} />}
        </div>
        <Card label={`${info?.title ?? block} in run ${number}`}>
          <Loaded query={data}>
            {(found) => (
              <BlockCard
                detail={detail}
                run={ofRun}
                data={found}
                tab={tab}
                onTab={setTab}
                onTry={chooseTry}
              />
            )}
          </Loaded>
        </Card>
      </div>
    </>
  );
}

function BlockCard(props: {
  detail: PipelineDetail;
  run: RunDetail | undefined;
  data: BlockDetail;
  tab: Tab;
  onTab: (tab: Tab) => void;
  onTry: (attempt: number) => void;
}) {
  const { detail, run, data, tab, onTab, onTry } = props;
  const now = useNow(isUnfinished(data.run.state));
  const { attempts } = data.block;
  const isManyTries = attempts.length > 1;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'log', label: 'Log' },
    { id: 'data', label: 'Data in and out' },
    { id: 'settings', label: 'Settings used' },
    { id: 'tries', label: isManyTries ? `Tries, ${attempts.length}` : 'Tries' },
    { id: 'details', label: 'Details' },
    { id: 'code', label: 'Code' },
  ];
  const about = { detail, run, data, now };
  return (
    <>
      <WhatHappened {...about} onSeeSetting={() => onTab('settings')} />
      <Numbers data={data} />
      <Tabs label="About this block" tabs={tabs} value={tab} onChange={onTab}>
        {tab === 'log' && (
          <>
            {isManyTries && (
              <div style={{ padding: '12px 20px 0' }}>
                <Segments
                  label="Try"
                  options={attempts.map((one) => ({
                    id: String(one.attempt),
                    label: `Try ${one.attempt}`,
                  }))}
                  value={String(data.attempt)}
                  onChange={(next) => onTry(Number(next))}
                />
              </div>
            )}
            <LogTab
              key={`${data.run.number}/${data.info.id}/${data.attempt}`}
              project={detail.project}
              pipeline={detail.key}
              run={data.run.number}
              block={data.info.id}
              attempt={attempts.length ? data.attempt : 0}
              zone={detail.timezone}
              isGoing={isUnfinished(data.run.state)}
            />
          </>
        )}
        {tab === 'data' && <DataTab detail={detail} data={data} />}
        {tab === 'settings' && <SettingsTab data={data} />}
        {tab === 'tries' && (
          <TriesTab
            detail={detail}
            data={data}
            now={now}
            onOpenLog={(attempt) => {
              onTab('log');
              onTry(attempt);
            }}
          />
        )}
        {tab === 'details' && <DetailsTab {...about} />}
        {tab === 'code' && <CodeTab name={data.info.title} code={data.info.code} />}
      </Tabs>
    </>
  );
}
