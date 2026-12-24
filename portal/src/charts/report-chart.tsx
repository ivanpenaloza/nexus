import { lazy, Suspense } from 'react';
import { HeadingXSmall, ParagraphSmall } from 'baseui/typography';

import { Loading, Panel } from '../components/layout';
import { HeatmapChart } from './heatmap-chart';
import { TableChart } from './table-chart';
import { XyChart } from './xy-chart';

import type { Chart } from '../api/types';

// The street map brings a large library, so it loads only for reports with a map.
const MapChart = lazy(() => import('./map-chart'));

function Body({ chart }: { chart: Chart }) {
  switch (chart.type) {
    case 'map':
      return (
        <Suspense fallback={<Loading />}>
          <MapChart chart={chart} />
        </Suspense>
      );
    case 'heatmap':
      return <HeatmapChart chart={chart} />;
    case 'table':
      return <TableChart chart={chart} />;
    default:
      return <XyChart chart={chart} />;
  }
}

/** One chart of a report, with its title and what it shows. */
export function ReportChart({ chart }: { chart: Chart }) {
  return (
    <Panel>
      <HeadingXSmall as="h3" marginTop={0} marginBottom="scale200">
        {chart.title}
      </HeadingXSmall>
      {chart.description && (
        <ParagraphSmall color="contentSecondary" marginTop={0} marginBottom="scale500">
          {chart.description}
        </ParagraphSmall>
      )}
      <Body chart={chart} />
    </Panel>
  );
}
