import { useContext } from 'react';
import { BaseProvider, createTheme } from 'baseui';
import { LayersContext } from 'baseui/layer';
import { ThemeProvider as BaseUIThemeProvider } from 'baseui/styles';

import { capitalizeFirstLetter } from '#core/utils/string-utils';
import { GRID_OVERRIDES } from './shared';

import type { Theme } from 'baseui';
import type { IconMap } from '#core/providers/icon-provider/types';
import type { ThemeOverrides } from './types';

export function ThemeProvider({
  children,
  icons,
  theme,
  overrides,
}: {
  children: React.ReactNode;
  icons?: IconMap;
  theme?: Theme;
  /** Theme values (colors, borders, typography, ...) merged over the default theme. Ignored when `theme` is given. */
  overrides?: ThemeOverrides;
}) {
  const { host } = useContext(LayersContext);
  const hasParentProvider = host !== undefined;

  // TODO: rename Icons to be PascalCase #364
  const iconEntries = icons
    ? Object.fromEntries(
        Object.entries(icons).map(([key, value]) => [capitalizeFirstLetter(key), value])
      )
    : {};

  const resolvedTheme =
    theme ?? createTheme({ ...GRID_OVERRIDES, ...overrides, icons: iconEntries });

  if (hasParentProvider) {
    return <BaseUIThemeProvider theme={resolvedTheme}>{children}</BaseUIThemeProvider>;
  }

  return <BaseProvider theme={resolvedTheme}>{children}</BaseProvider>;
}
