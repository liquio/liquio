import { base, typescript } from './eslint.config.mjs';

// Run from the repo root (see lint:types): ESLint 9 skips files outside its working directory, and front-core lives outside this app.
// Lints ts/tsx of this app and of packages/front-core with the TypeScript rules applied to every file.
export default [
  {
    ...base,
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      ...base.languageOptions,
      ...typescript.languageOptions,
      parserOptions: {
        ...base.languageOptions.parserOptions,
        ...typescript.languageOptions.parserOptions
      }
    },
    plugins: { ...base.plugins, ...typescript.plugins },
    rules: { ...base.rules, ...typescript.rules }
  }
];
