import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Checkbox } from 'baseui/checkbox';

import { DataTable } from '../components/data-table';
import { bySettingOrder, formatSetting, settingInfo } from './recipe/setting-names';
import { WithoutRun, withRuns, WithTraining } from './with-training';

import type { ChartProps } from './chart-panel';
import type { TrainedVersion } from './with-training';

/** How each version was trained, side by side. */
export function SettingsCompare({ projectKey, runs }: ChartProps) {
  return (
    <WithTraining projectKey={projectKey} runs={runs}>
      {(_, versions, training) => {
        const trained = withRuns(versions, training);
        return (
          <>
            {trained.length > 0 && <Settings versions={trained} />}
            <WithoutRun projectKey={projectKey} versions={versions} trained={trained} />
          </>
        );
      }}
    </WithTraining>
  );
}

function Settings({ versions }: { versions: TrainedVersion[] }) {
  const [css, theme] = useStyletron();
  const [isAll, setIsAll] = useState(false);
  const all = [...new Set(versions.flatMap((v) => Object.keys(v.trained.settings)))].sort(
    bySettingOrder
  );
  const isDifferent = (name: string) =>
    new Set(versions.map((v) => v.trained.settings[name])).size > 1;
  const canFilter = versions.length > 1;
  const rows = canFilter && !isAll ? all.filter(isDifferent) : all;

  return (
    <div>
      {canFilter && (
        <div style={{ marginBottom: 16 }}>
          <Checkbox checked={isAll} onChange={(event) => setIsAll(event.currentTarget.checked)}>
            Show also the {all.length - all.filter(isDifferent).length} settings that are equal
          </Checkbox>
        </div>
      )}
      <DataTable
        caption="Settings side by side"
        columns={[
          { header: 'Setting', cell: (name: string) => settingInfo(name).label },
          ...versions.map((version) => ({
            header: version.label,
            cell: (name: string) => {
              const value = version.trained.settings[name];
              const most = Math.max(
                ...versions.map(({ trained }) => Math.abs(Number(trained.settings[name])) || 0)
              );
              return (
                <>
                  {formatSetting(value)}
                  {typeof value === 'number' && most > 0 && (
                    <div
                      aria-hidden="true"
                      className={css({
                        height: '8px',
                        marginTop: theme.sizing.scale100,
                        borderRadius: '3px',
                        backgroundColor: theme.colors.backgroundSecondary,
                      })}
                    >
                      <div
                        className={css({ height: '100%', borderRadius: '3px' })}
                        style={{
                          width: `${(Math.abs(value) / most) * 100}%`,
                          backgroundColor: version.color,
                        }}
                      />
                    </div>
                  )}
                </>
              );
            },
          })),
        ]}
        rows={rows}
        rowKey={(name) => name}
      />
    </div>
  );
}
