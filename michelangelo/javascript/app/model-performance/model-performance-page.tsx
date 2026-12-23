import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Notification } from 'baseui/notification';
import { Select } from 'baseui/select';
import { styled } from 'baseui/styles';
import { HeadingMedium, ParagraphSmall } from 'baseui/typography';

import { evaluateModel, listModelTypes } from './kpi-api';
import { ModelPerformanceReport } from './model-performance-report';

import type { ModelTypeInfo } from './types';

export const MODEL_PERFORMANCE_PATH = 'model-performance';

/**
 * Upload a scored dataset, pick the model type, and see that type's KPIs and graphics.
 * Which KPIs and graphics appear is decided entirely by the KPI API's registries.
 */
export function ModelPerformancePage() {
  const modelTypes = useQuery({ queryKey: ['kpi', 'model-types'], queryFn: listModelTypes });
  const evaluation = useMutation({ mutationFn: evaluateModel });

  const [selectedName, setSelectedName] = useState<string>();
  const [file, setFile] = useState<File>();
  const [threshold, setThreshold] = useState('0.5');

  const selected =
    modelTypes.data?.find((type) => type.name === selectedName) ?? modelTypes.data?.[0];
  const usesThreshold = selected?.name === 'binary';
  const thresholdValue = Number(threshold);
  const thresholdValid = threshold !== '' && thresholdValue >= 0 && thresholdValue <= 1;
  const error = modelTypes.error ?? evaluation.error;

  return (
    <PageSection>
      <HeadingMedium as="h1" marginTop="0" marginBottom="0">
        Model performance
      </HeadingMedium>
      <ParagraphSmall marginTop="0" color="contentSecondary">
        Upload a scored dataset as CSV to calculate the KPIs and graphics for its model type.
      </ParagraphSmall>

      <EvaluationForm
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (selected && file && thresholdValid) {
            evaluation.mutate({ modelType: selected.name, file, threshold: thresholdValue });
          }
        }}
      >
        <FormField>
          <FormControl label="Model type" htmlFor="model-type">
            <Select
              id="model-type"
              clearable={false}
              searchable={false}
              isLoading={modelTypes.isLoading}
              options={modelTypes.data?.map((type) => ({ id: type.name, label: type.label }))}
              value={selected ? [{ id: selected.name, label: selected.label }] : []}
              onChange={({ value }) => setSelectedName(value[0]?.id?.toString())}
            />
          </FormControl>
        </FormField>
        <FormField>
          <FormControl
            label="Scored dataset (CSV)"
            htmlFor="dataset"
            caption={columnHint(selected)}
          >
            <input
              id="dataset"
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFile(event.target.files?.[0])}
            />
          </FormControl>
        </FormField>
        {usesThreshold && (
          <FormField>
            <FormControl
              label="Decision threshold"
              htmlFor="threshold"
              error={thresholdValid ? undefined : 'Use a number between 0 and 1'}
            >
              <Input
                id="threshold"
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
              />
            </FormControl>
          </FormField>
        )}
        <SubmitCell>
          <Button
            type="submit"
            disabled={!selected || !file || !thresholdValid}
            isLoading={evaluation.isPending}
          >
            Calculate
          </Button>
        </SubmitCell>
      </EvaluationForm>

      {error && (
        <Notification kind="negative" overrides={{ Body: { style: { width: 'auto' } } }}>
          {error.message}
        </Notification>
      )}

      {evaluation.data && <ModelPerformanceReport report={evaluation.data} />}
    </PageSection>
  );
}

function columnHint(type?: ModelTypeInfo): string | undefined {
  return type ? `e.g. columns ${Object.keys(type.columns).join(', ')}` : undefined;
}

const PageSection = styled('section', ({ $theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: $theme.sizing.scale600,
  paddingBlock: $theme.sizing.scale800,
}));

const EvaluationForm = styled('form', ({ $theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
  alignItems: 'start',
  columnGap: $theme.sizing.scale600,
  padding: $theme.sizing.scale700,
  backgroundColor: $theme.colors.backgroundSecondary,
  borderRadius: $theme.borders.radius500,
}));

const FormField = styled('div', { minWidth: 0 });

// Lines the button up with the inputs, which sit below a label.
const SubmitCell = styled('div', ({ $theme }) => ({
  paddingTop: $theme.sizing.scale900,
}));
