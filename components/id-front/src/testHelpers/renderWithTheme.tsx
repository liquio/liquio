import type { ReactElement, ReactNode } from 'react';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import { ThemeProvider as StylesThemeProvider } from '@mui/styles';
import { render, type RenderResult } from '@testing-library/react';

import theme from 'themes';
import createMuiTheme from 'themes/createMuiTheme';

// Same theme construction and provider nesting as src/App.tsx.
const muiTheme = createMuiTheme(theme);

/** The providers as a `wrapper`, so that `rerender` keeps them. */
export function ThemeWrapper({ children }: { children?: ReactNode }) {
  return (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={muiTheme}>
        <StylesThemeProvider theme={muiTheme}>{children}</StylesThemeProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  );
}

/** Wraps ui with id-front's real MUI theme, matching App.jsx's provider nesting. */
export default function renderWithTheme(ui: ReactElement): RenderResult {
  return render(ui, { wrapper: ThemeWrapper });
}
