import {
  StyledEngineProvider,
  ThemeProvider
} from '@mui/material/styles';
import { ThemeProvider as StylesThemeProvider } from '@mui/styles';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import React, { Suspense } from 'react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import store from 'store';
import 'dayjs/locale/nl';
import 'dayjs/locale/de';
import 'dayjs/locale/fr';
import 'dayjs/locale/uk';
import 'focus-visible';

import 'assets/css/fonts.css';
import 'assets/css/main.css';
import Auth from 'components/Auth';
import BlockScreen from 'components/Auth/BlockScreen';
import { getAppLanguage } from 'helpers/localization';
import theme from 'core/theme';
import translation from 'core/translation';
import { getConfig } from 'helpers/configLoader';
import createMuiTheme from 'helpers/createMuiTheme';

const AppRouter = React.lazy(() => import('components/AppRouter'));
const WebChat = React.lazy(() => import('components/WebChat'));

export default function getApp(): React.ReactElement {
  const config = getConfig();

  const translations = translation();

  const auth = (
    <TranslatorProvider translations={translations}>
      <Auth>
        <Suspense fallback={<BlockScreen open={true} transparentBackground={true} />}>
          <AppRouter />
          <WebChat />
        </Suspense>
      </Auth>
    </TranslatorProvider>
  );

  const storeProvider = <Provider store={store}>{auth}</Provider>;
  const muiTheme = createMuiTheme(theme as never);

  const themeProvider = (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={muiTheme}>
        <StylesThemeProvider theme={muiTheme}>{storeProvider}</StylesThemeProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  );

  // dayjs locales are named as the app languages
  const locale = getAppLanguage(config?.defaultLanguage);

  return (
    <LocalizationProvider
      dateAdapter={AdapterDayjs}
      adapterLocale={locale}
    >
      {themeProvider}
    </LocalizationProvider>
  );
}
