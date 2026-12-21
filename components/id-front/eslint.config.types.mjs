import { base, typescript } from './eslint.config.mjs';

// Lints ts/tsx with the TypeScript rules applied to every file.
export default [
  {
    ...base,
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      ...base.languageOptions,
      ...typescript.languageOptions,
      parserOptions: { ...base.languageOptions.parserOptions, ...typescript.languageOptions.parserOptions },
    },
    plugins: { ...base.plugins, ...typescript.plugins },
    rules: { ...base.rules, ...typescript.rules },
  },
];
