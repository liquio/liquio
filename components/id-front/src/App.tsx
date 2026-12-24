import React from 'react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { ThemeProvider, StyledEngineProvider } from '@mui/material/styles';
import { ThemeProvider as StylesThemeProvider } from '@mui/styles';
import createMuiTheme from 'themes/createMuiTheme';
import { Router, Route, Switch, Redirect } from 'react-router-dom';
import type { RouteProps } from 'react-router-dom';
import { createBrowserHistory } from 'history';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import store from 'store';

import { getConfig } from 'helpers/configLoader';
import 'assets/css/main.css';
import translations, { getLanguage } from 'variables/translations';
import 'dayjs/locale/de';
import 'dayjs/locale/fr';
import 'dayjs/locale/nl';
import 'dayjs/locale/uk';
import indexRoutes from 'routes';
import Auth from 'components/Auth';
import theme from 'themes';

// Nothing in `routes` has `redirect` or `to`, so the `Redirect` branch below is never taken (kept).
type AppRoute = (typeof indexRoutes)[number] & { redirect?: boolean; to?: string };

export default function App() {
  const config = getConfig();

  const language = getLanguage();

  React.useEffect(() => {
    document.title = config.APP_TITLE as string;
    document.documentElement.lang = language;
  }, [config.APP_TITLE, language]);

  const hist = createBrowserHistory();

  const createRoute = (prop: AppRoute, key: number) => {
    const { redirect, to } = prop;
    if (redirect) {
      return <Redirect to={to as string} key={key} />;
    }
    // The routed components ignore the route props, so `component` is typed for that (see `routes`); `Route` is not.
    return <Route exact={true} {...(prop as RouteProps)} key={key} />;
  };

  const router = (
    <Router history={hist}>
      <Switch>{indexRoutes.map(createRoute)}</Switch>
    </Router>
  );

  const auth = (
    <TranslatorProvider translations={translations(config.APP_NAME)}>
      <Auth>{router}</Auth>
    </TranslatorProvider>
  );

  const storeProvider = <Provider store={store}>{auth}</Provider>;

  const muiTheme = createMuiTheme(theme);

  const themeProvider = (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={muiTheme}>
        <StylesThemeProvider theme={muiTheme}>{storeProvider}</StylesThemeProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  );

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={language}>
      {themeProvider}
    </LocalizationProvider>
  );
}
