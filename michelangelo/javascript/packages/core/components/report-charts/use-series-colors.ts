import { useStyletron } from 'baseui';

/** Colours for the series of a chart, taken from the theme so charts follow the app's look. */
export function useSeriesColors(): string[] {
  const [, theme] = useStyletron();
  return [
    theme.colors.contentPrimary,
    theme.colors.borderSelected,
    theme.colors.accent,
    theme.colors.positive,
    theme.colors.warning,
    theme.colors.contentTertiary,
    theme.colors.negative,
    theme.colors.contentSecondary,
  ];
}
