import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';

export default defineConfig({
  site: 'https://liquio.github.io',
  base: '/liquio',
  trailingSlash: 'always',
  // Released versions link to the old address. Astro adds the base to the source only.
  redirects: { '/start/first-service/': '/liquio/tutorials/first-service/' },
  // src/release.ts and src/plugins.ts read files outside docs/. Never allow '..': config/ in the repo root holds secrets.
  vite: { server: { fs: { allow: ['.', '../helm-chart', '../packages/task-payone-plugin', '../packages/event-xroad-plugin'] } } },
  integrations: [
    starlight({
      title: 'Liquio Community Edition',
      logo: {
        light: './src/assets/liquio-docs-logo-light-theme.svg',
        dark: './src/assets/liquio-docs-logo-dark-theme.svg',
        replacesTitle: true,
      },
      defaultLocale: 'root',
      locales: { root: { label: 'English', lang: 'en' } },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/liquio/liquio' }],
      sidebar: [
        { label: 'Get started', items: [{ autogenerate: { directory: 'start' } }] },
        { label: 'Tutorials', items: [{ autogenerate: { directory: 'tutorials' } }] },
        { label: 'Deploy',items: [{ autogenerate: { directory: 'deploy' } }] },
        {
          label: 'Configuration',
          items: [
            'configuration/settings',
            { label: 'Sign-in', items: [{ autogenerate: { directory: 'configuration/auth' } }] },
            { label: 'Plugins', items: [{ autogenerate: { directory: 'configuration/plugins' } }] },
          ],
        },
        { label: 'Concepts', items: [{ autogenerate: { directory: 'concepts' } }] },
      ],
      plugins: [starlightLinksValidator()],
    }),
  ],
});
