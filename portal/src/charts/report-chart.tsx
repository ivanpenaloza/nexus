import { HeadingXSmall, ParagraphSmall } from 'baseui/typography';

import { Panel } from '../components/layout';
import { HeatmapChart } from './heatmap-chart';
import { MapChart } from './map-chart';
import { TableChart } from './table-chart';
import { XyChart } from './xy-chart';

import type { Chart } from '../api/types';

function Body({ chart }: { chart: Chart }) {
  switch (chart.type) {
    case 'map':
      return <MapChart chart={chart} />;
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
