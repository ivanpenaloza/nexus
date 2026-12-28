import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useModels } from '../api/hooks';
import { FormDialog } from '../components/form-dialog';
import { Loaded } from '../components/layout';
import { FieldRow, Fields, Help, NumberField, SelectField } from './fields';
import { usePrepareTrainingSet, useTables } from './hooks';
import { tablePath } from './paths';

import type { Table, TableDetail, TrainingSetIn } from './types';

const USUAL = { test_share: 20, test_customers: 25, validation_share: 15, most_without: 2 };
type Shares = typeof USUAL;

/** The settings of a training set that is already there. */
function settingsOf(table: TableDetail | undefined): Partial<TrainingSetIn> {
  return (table?.settings ?? {}) as Partial<TrainingSetIn>;
}

const optionsOf = (tables: Table[]) => tables.map(({ key, name }) => ({ id: key, label: name }));

/** What a model learns from. With `again`, the same one with other settings. */
export function TrainingDialog(props: {
  project: string;
  again?: TableDetail;
  onClose: () => void;
}) {
  const { project, again, onClose } = props;
  const navigate = useNavigate();
  const tables = useTables(project);
  const models = useModels(project);
  const prepare = usePrepareTrainingSet(project);
  const before = settingsOf(again);
  const [model, setModel] = useState<string | null>(null);
  const [features, setFeatures] = useState<string | null>(before.features ?? null);
  const [outcomes, setOutcomes] = useState<string | null>(before.outcomes ?? null);
  const [shares, setShares] = useState<Shares>(
    () =>
      Object.fromEntries(
        Object.entries(USUAL).map(([name, usual]) => [name, before[name as keyof Shares] ?? usual])
      ) as Shares
  );

  const all = tables.data?.tables ?? [];
  const gold = all.filter((table) => table.kind === 'shared');
  const later = all.filter((table) => table.kind === 'table' && table.outcome);
  const mine = (models.data ?? []).filter((one) => !again || one.key === again.model);
  const chosen = {
    model: model ?? mine[0]?.key,
    features: features ?? gold[0]?.key,
    outcomes: outcomes ?? later[0]?.key,
  };
  const isThere = all.some((table) => chosen.model && table.model === chosen.model);
  const share = (name: keyof Shares) => ({
    unit: '%',
    value: shares[name],
    onChange: (value: number | null) => setShares({ ...shares, [name]: value ?? 0 }),
  });

  return (
    <FormDialog
      title={again ? 'Prepare it again' : 'Prepare a training set'}
      submitLabel="Prepare"
      isWide
      isSaving={prepare.isPending}
      error={prepare.error}
      canSubmit={Boolean(chosen.model && chosen.features && chosen.outcomes)}
      onSubmit={() =>
        prepare.mutate(
          { ...chosen, ...shares },
          {
            onSuccess: (table) => {
              onClose();
              navigate(tablePath(project, table.key));
            },
          }
        )
      }
      onClose={onClose}
    >
      <Loaded query={tables}>
        {() => (
          <Loaded query={models}>
            {() => (
              <Fields>
                {mine.length ? (
                  <SelectField
                    label="Model that learns"
                    options={mine.map(({ key, name }) => ({ id: key, label: name }))}
                    value={chosen.model}
                    help={
                      isThere
                        ? 'It has a training set already. This makes a new version and keeps the others.'
                        : undefined
                    }
                    onChange={setModel}
                  />
                ) : (
                  <Help>Register a model first, in the Models tab of the project.</Help>
                )}
                <FieldRow>
                  <SelectField
                    label="Features, from gold"
                    help="What is known on the day of the prediction."
                    options={optionsOf(gold)}
                    value={chosen.features ?? null}
                    onChange={setFeatures}
                  />
                  <SelectField
                    label="What happened later, from silver"
                    help="What the model learns to say."
                    options={optionsOf(later)}
                    value={chosen.outcomes ?? null}
                    onChange={setOutcomes}
                  />
                </FieldRow>
                <FieldRow>
                  <NumberField
                    label="Test, the newest rows"
                    min={5}
                    max={50}
                    help="Kept apart until the end. They are from later than what the model learns from."
                    {...share('test_share')}
                  />
                  <NumberField
                    label="Customers only for the test"
                    min={5}
                    max={50}
                    help="Used when the same customers come every month. No customer is in two parts."
                    {...share('test_customers')}
                  />
                  <NumberField
                    label="Validation, of the customers"
                    min={5}
                    max={50}
                    help="To choose the best training. The others are for the training."
                    {...share('validation_share')}
                  />
                  <NumberField
                    label="Rows without an outcome, at most"
                    min={0}
                    max={100}
                    help="With more, it stops: the outcomes are not complete yet."
                    {...share('most_without')}
                  />
                </FieldRow>
              </Fields>
            )}
          </Loaded>
        )}
      </Loaded>
    </FormDialog>
  );
}
