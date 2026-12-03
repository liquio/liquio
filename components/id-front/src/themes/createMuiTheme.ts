import { createTheme } from '@mui/material/styles';
import type { Theme, ThemeOptions } from '@mui/material/styles';

type LegacyTheme = {
  overrides?: Record<string, unknown>;
  palette?: { type?: 'light' | 'dark'; [key: string]: unknown };
  [key: string]: unknown;
};

/** Builds a MUI theme from the project theme, which still uses the v4 shape (`overrides`, `palette.type`). */
export default function createMuiTheme(legacy: object): Theme {
  const { overrides = {}, palette, ...rest } = legacy as LegacyTheme;
  const { type, ...paletteRest } = palette || {};

  const components = Object.fromEntries(Object.entries(overrides).map(([name, styleOverrides]) => [name, { styleOverrides }]));

  return createTheme({
    ...rest,
    palette: { ...paletteRest, ...(type ? { mode: type } : {}) },
    components,
  } as ThemeOptions);
}
