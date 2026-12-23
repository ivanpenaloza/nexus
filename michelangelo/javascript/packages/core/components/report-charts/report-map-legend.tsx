import { styled } from 'baseui/styles';

import type { MapPointGroup } from './types';

/** The map's groups with their colours and sizes. Each one is a switch that shows or hides it. */
export function ReportMapLegend({
  groups,
  hidden,
  onToggle,
}: {
  groups: MapPointGroup[];
  hidden: string[];
  onToggle: (name: string) => void;
}) {
  return (
    <LegendRow>
      {groups.map((group) => {
        const shown = !hidden.includes(group.name);
        return (
          <LegendButton
            key={group.name}
            type="button"
            aria-pressed={shown}
            $shown={shown}
            onClick={() => onToggle(group.name)}
          >
            <LegendDot $color={group.color} />
            {group.name} ({group.points.length.toLocaleString()})
          </LegendButton>
        );
      })}
    </LegendRow>
  );
}

const LegendRow = styled('div', ({ $theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: $theme.sizing.scale300,
  marginTop: $theme.sizing.scale400,
}));

const LegendButton = styled<'button', { $shown: boolean }>('button', ({ $theme, $shown }) => ({
  ...$theme.typography.LabelSmall,
  display: 'inline-flex',
  alignItems: 'center',
  gap: $theme.sizing.scale200,
  padding: `${$theme.sizing.scale200} ${$theme.sizing.scale500}`,
  color: $theme.colors.contentPrimary,
  backgroundColor: $theme.colors.backgroundSecondary,
  border: 'none',
  borderRadius: $theme.borders.buttonBorderRadius,
  cursor: 'pointer',
  opacity: $shown ? 1 : 0.45,
}));

const LegendDot = styled<'span', { $color: string }>('span', ({ $color }) => ({
  width: '10px',
  height: '10px',
  borderRadius: '50%',
  backgroundColor: $color,
}));
