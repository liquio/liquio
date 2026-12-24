import { createRequire } from 'node:module';
import { mergeConfig, defineConfig, configDefaults } from 'vitest/config';
import viteConfig from './vite.config.mjs';

const require = createRequire(import.meta.url);

export default mergeConfig(
  viteConfig,
  defineConfig({
    cacheDir: 'node_modules/.vite-vitest',
    resolve: {
      dedupe: [
        'react',
        'react-dom',
        // Optional peers of front-core: only this application installs them
        '@fullcalendar/core',
        '@fullcalendar/daygrid',
        '@fullcalendar/interaction',
        '@fullcalendar/react',
        '@fullcalendar/timegrid'
      ],
      alias: { '@testing-library/react': require.resolve('@testing-library/react') }
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.vitest.{ts,tsx}', '../../packages/front-core/**/*.vitest.{ts,tsx}'],
      // Admin-only editor: its icons live in admin-front's src/application, which cabinet-front does not have
      exclude: [
        ...configDefaults.exclude,
        '../../packages/front-core/components/CodeEditDialog/editors/VisualEditor/**'
      ],
      setupFiles: ['./src/setupVitest.ts'],
      restoreMocks: true
    }
  })
);
