import { Cell, Table } from '../control/ui';
import { settingText } from '../control/words';
import { Code, INK } from '../parts';
import { Pad } from './pad';

import type { BlockDetail } from '../types';

/** The values the block used in this run. */
export function SettingsTab({ data }: { data: BlockDetail }) {
  const { settings, problem, info, run } = data;
  const isUnused = data.block.attempts.length === 0;
  if (settings.length === 0) return <Pad note="This block has no settings.">{null}</Pad>;
  return (
    <Pad
      note={
        isUnused
          ? 'It would use these values. The block did not start.'
          : 'The values this run used.'
      }
    >
      <Table
        caption="Settings used"
        head={[
          { label: 'Setting' },
          { label: 'Name in Airflow', isExtra: true },
          { label: `Value in run ${run.number}` },
          { label: 'In the pipeline' },
        ]}
      >
        {settings.map((field) => {
          const usual = info.fields.find((one) => one.name === field.name);
          const isGuilty = field.name === problem?.setting;
          return (
            <tr key={field.name} style={{ backgroundColor: isGuilty ? '#FCE8EE' : undefined }}>
              <Cell isHead inset={isGuilty ? '8px' : undefined}>
                {field.label}
                {isGuilty && (
                  <span style={{ display: 'block', color: '#8A0031' }}>This limit stopped it</span>
                )}
              </Cell>
              <Cell isExtra>
                <Code>{field.name}</Code>
              </Cell>
              <Cell>
                <span style={{ fontWeight: field.changed ? 700 : 400, overflowWrap: 'anywhere' }}>
                  {settingText(field.value, field)}
                </span>
              </Cell>
              <Cell isLast>
                {field.changed && info.stage === 'data' ? (
                  <span style={{ color: INK.soft }}>Nexus says it in each run</span>
                ) : field.changed ? (
                  <>
                    <strong style={{ color: '#0A4C90' }}>Changed for this run.</strong>{' '}
                    {usual && `It is ${settingText(usual.value, usual)}.`}
                  </>
                ) : (
                  <span style={{ color: INK.soft }}>Same</span>
                )}
              </Cell>
            </tr>
          );
        })}
      </Table>
    </Pad>
  );
}
