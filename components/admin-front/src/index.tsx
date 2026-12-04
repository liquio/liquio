import { createRoot } from 'react-dom/client';

// Removed static import to avoid loading App before config is ready
// import App from 'App';
import * as serviceWorker from 'serviceWorker';
import { loadConfig } from 'core/helpers/configLoader';

import APP_DEFAULTS from './configDefaults';

const STAGE_MESSAGES = {
  config: 'Failed to load application configuration',
  app: 'Failed to load the application',
} as const;

const MAX_ERROR_LENGTH = 500;

const showBootError = (stage: keyof typeof STAGE_MESSAGES, error: unknown) => {
  console.error(`Failed to initialize app (${stage}):`, error);

  const root = document.getElementById('root');
  if (!root) {
    return;
  }

  const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);

  const alert = document.createElement('div');
  alert.setAttribute('role', 'alert');
  alert.textContent = STAGE_MESSAGES[stage];

  const pre = document.createElement('pre');
  pre.textContent = details.slice(0, MAX_ERROR_LENGTH);

  root.textContent = '';
  root.appendChild(alert);
  root.appendChild(pre);
};

const initializeApp = async () => {
  let environment: string | undefined;

  try {
    const { application } = await loadConfig(APP_DEFAULTS);
    const { name } = application;
    environment = application.environment;

    if (typeof name === 'string' && name.trim()) {
      document.title = name;
    }
  } catch (error) {
    showBootError('config', error);
    return;
  }

  try {
    // Defer loading App until after config is initialized
    const { default: App } = await import('App');

    createRoot(document.getElementById('root')!).render(<App />);
  } catch (error) {
    showBootError('app', error);
    return;
  }

  // If you want your app to work offline and load faster, you can change
  // unregister() to register() below. Note this comes with some pitfalls.
  // Learn more about service workers: http://bit.ly/CRA-PWA

  if (environment === 'prod') {
    serviceWorker.register();
  } else {
    serviceWorker.unregister();
  }
};

initializeApp();
