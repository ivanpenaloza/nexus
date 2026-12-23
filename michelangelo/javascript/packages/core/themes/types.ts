import type { createTheme } from 'baseui';

/** Theme values (colors, borders, typography, ...) an app may deep-merge over the default theme. */
export type ThemeOverrides = NonNullable<Parameters<typeof createTheme>[0]>;
