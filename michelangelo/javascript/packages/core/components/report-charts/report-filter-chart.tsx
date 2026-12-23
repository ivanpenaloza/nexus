import { FormControl } from 'baseui/form-control';
import { Select } from 'baseui/select';
import { Slider } from 'baseui/slider';

import { FILTER_TYPE } from './constants';

import type { ReportChart, ReportFilterChange, ReportFilterSelection } from './types';

/** The control for one of the report's filters: a segment picker or a threshold slider. */
export function ReportFilterChart({
  chart,
  selection,
  onChange,
}: {
  chart: ReportChart;
  selection: ReportFilterSelection;
  onChange: ReportFilterChange;
}) {
  const filter = chart.filter;
  const id = filter?.filterId;
  if (!filter || !id) return null;
  const label = chart.title ?? id;

  if (filter.filterType === FILTER_TYPE.THRESHOLD) {
    const values = filter.filterValues ?? [];
    const index = Math.max(0, values.indexOf(selection.thresholds[id]));
    return (
      <FormControl label={`${label}: ${values[index]?.toFixed(3) ?? ''}`}>
        <Slider
          min={0}
          max={Math.max(values.length - 1, 1)}
          step={1}
          value={[index]}
          onChange={({ value }) =>
            onChange({
              ...selection,
              thresholds: { ...selection.thresholds, [id]: values[value[0]] },
            })
          }
          overrides={{ TickBar: () => null, ThumbValue: () => null }}
        />
      </FormControl>
    );
  }

  const options = (filter.segmentValues ?? []).map((value) => ({ id: value, label: value }));
  const selected = selection.segments[id] ?? [];
  return (
    <FormControl label={label} htmlFor={`report-filter-${id}`}>
      <Select
        id={`report-filter-${id}`}
        multi={filter.filterType !== FILTER_TYPE.SEGMENT}
        clearable={false}
        options={options}
        value={options.filter((option) => selected.includes(option.id))}
        onChange={({ value }) => {
          const next = value.map((option) => String(option.id));
          // An empty selection would blank every chart, so the last one stays.
          if (next.length > 0) {
            onChange({ ...selection, segments: { ...selection.segments, [id]: next } });
          }
        }}
      />
    </FormControl>
  );
}
