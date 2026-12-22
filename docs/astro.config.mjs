import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';

export default defineConfig({
  site: 'https://liquio.github.io',
  base: '/liquio',
  trailingSlash: 'always',
  // src/release.ts reads ../helm-chart/Chart.yaml. Never allow '..': config/ in the repo root holds secrets.
  vite: { server: { fs: { allow: ['.', '../helm-chart'] } } },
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
        { label: 'Deploy', items: [{ autogenerate: { directory: 'deploy' } }] },
        { label: 'Concepts', items: [{ autogenerate: { directory: 'concepts' } }] },
      ],
      plugins: [starlightLinksValidator()],
    }),
  ],
});
