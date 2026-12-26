import { cleanup, render, screen } from '@testing-library/react';
import { Client } from 'styletron-engine-atomic';
import { Provider as Styletron } from 'styletron-react';
import { afterEach, expect, it } from 'vitest';

import { HeatmapChart } from '../heatmap-chart';

import type { HeatmapChart as HeatmapSpec } from '../../api/types';

afterEach(cleanup);

function draw(labels: string[], values: number[][]) {
  const chart: HeatmapSpec = {
    graphic: 'confusion',
    type: 'heatmap',
    title: 'Confusion matrix',
    description: '',
    x_axis: 'Predicted',
    y_axis: 'Observed',
    x_labels: labels,
    y_labels: labels,
    values,
  };
  render(
    <Styletron value={new Client()}>
      <HeatmapChart chart={chart} />
    </Styletron>
  );
}

it('shows each count with its share of the row', () => {
  draw(
    ['0', '1'],
    [
      [19422, 2073],
      [1306, 1199],
    ]
  );
  expect(screen.getByRole('table', { name: 'Confusion matrix' })).toBeTruthy();
  const cells = screen.getAllByTitle(/of observed/).map((cell) => cell.textContent);
  expect(cells).toEqual(['19,42290.4%', '2,0739.6%', '1,30652.1%', '1,19947.9%']);
});

it('leaves the shares out of the cells when there are many classes', () => {
  const labels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  draw(
    labels,
    labels.map((_, row) => labels.map((_, column) => (row === column ? 90 : 0)))
  );
  const cells = screen.getAllByTitle(/of observed/);
  expect(cells).toHaveLength(64);
  expect(cells[0].textContent).toBe('90');
  expect(cells[0].getAttribute('title')).toBe('100.0% of observed A');
});
