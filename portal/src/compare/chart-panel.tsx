import { useStyletron } from 'baseui';
import { HeadingXSmall, ParagraphMedium, ParagraphSmall } from 'baseui/typography';

import { Panel } from '../components/layout';

import type { ReactNode } from 'react';
import type { Run } from './runs';

/** What every chart of the Compare page is given. */
export type ChartProps = {
  projectKey: string;
  /** The evaluations that are not hidden. */
  runs: Run[];
  /** The one the others are compared against. */
  baseline: Run;
  /** The one that is pointed at, in any chart. */
  highlight: number | undefined;
  onHighlight: (id: number | undefined) => void;
};

export function ChartPanel(props: { title: string; about?: ReactNode; children: ReactNode }) {
  return (
    <Panel>
      <HeadingXSmall as="h3" marginTop={0} marginBottom="scale200">
        {props.title}
      </HeadingXSmall>
      {props.about && (
        <ParagraphSmall color="contentSecondary" marginTop={0} marginBottom="scale500">
          {props.about}
        </ParagraphSmall>
      )}
      {props.children}
    </Panel>
  );
}

/** Charts beside each other, as many in a row as fit. */
export function ChartGrid(props: { narrowest: number; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${props.narrowest}px, 100%), 1fr))`,
        gap: theme.sizing.scale600,
      })}
    >
      {props.children}
    </div>
  );
}

/** Why a chart has nothing to draw, and what would change that. */
export function NothingToDraw({ children }: { children: ReactNode }) {
  return (
    <Panel>
      <ParagraphMedium margin={0} color="contentSecondary">
        {children}
      </ParagraphMedium>
    </Panel>
  );
}
