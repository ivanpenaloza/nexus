import { useState } from 'react';
import { Button } from 'baseui/button';

import { FormDialog } from '../components/form-dialog';
import { Section } from '../components/layout';
import { Facts } from '../pipelines/one/table';
import { Card } from '../pipelines/parts';
import { Fields, Help, Wrong } from './fields';
import { useChangeRules } from './hooks';
import { customerOf, problemOf } from './rules';
import { ArrivalForm, ColumnsForm } from './rules-form';
import { counted } from './words';

import type { Rules, TableDetail } from './types';

/** What a good row of this table is, in the words of the form that changes it. */
export function RulesSection(props: {
  project: string;
  table: TableDetail & { rules: Rules };
  canEdit: boolean;
}) {
  const { project, table, canEdit } = props;
  const { rules } = table;
  const [isChanging, setIsChanging] = useState(false);
  const personal = rules.columns.filter((column) => column.kind === 'personal');
  return (
    <Section
      title="Rules"
      lead="They are for the files that arrive from now on. Those already here keep the rules they had."
      action={
        canEdit && (
          <Button kind="secondary" size="compact" onClick={() => setIsChanging(true)}>
            Change the rules
          </Button>
        )
      }
    >
      <Card>
        <Facts
          caption={`Rules of ${table.name}`}
          facts={[
            { name: 'Who the customer is', value: customerOf(rules) ?? 'No column says it' },
            { name: 'The day of each row', value: rules.day ?? 'No column says it' },
            ...(rules.outcome ? [{ name: 'What happened later', value: rules.outcome }] : []),
            { name: 'Which row it is', value: rules.key.join(' and ') },
            {
              name: 'What each file brings',
              value: rules.adds ? 'Only what is new' : 'Everything',
            },
            {
              name: 'Known after',
              value: rules.known_after ? counted(rules.known_after, 'day') : 'The same day',
            },
            { name: 'Bad rows, at most', value: `${rules.most_bad}%` },
            {
              name: 'Personal, only in bronze',
              value: personal.map((column) => column.name).join(', ') || 'No column',
            },
          ]}
        />
      </Card>
      {isChanging && (
        <RulesDialog project={project} table={table} onClose={() => setIsChanging(false)} />
      )}
    </Section>
  );
}

function RulesDialog(props: {
  project: string;
  table: TableDetail & { rules: Rules };
  onClose: () => void;
}) {
  const { project, table, onClose } = props;
  const change = useChangeRules(project);
  const [rules, setRules] = useState(table.rules);
  const problem = problemOf(rules);
  return (
    <FormDialog
      title={`Rules of ${table.name}`}
      submitLabel="Save the rules"
      isWide
      isSaving={change.isPending}
      error={change.error}
      canSubmit={!problem}
      onSubmit={() => change.mutate({ table: table.key, rules }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Fields>
        <Help>
          They are for the files that arrive from now on. To clean an old file with them, use “Use
          the new rules” beside its version.
        </Help>
        <ColumnsForm rules={rules} onChange={setRules} />
        <ArrivalForm rules={rules} onChange={setRules} />
        {problem && <Wrong>{problem}</Wrong>}
      </Fields>
    </FormDialog>
  );
}
