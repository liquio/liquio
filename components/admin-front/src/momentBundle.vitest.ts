// @vitest-environment node
// Node resolves every `moment` import to the same file, only a real bundle shows which copy the app gets.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type Moment from 'moment';
import { build, type Rollup } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';

const ENTRY_ID = 'virtual:moment-entry';

interface Bundled {
  moment: typeof Moment;
  momentTimezone?: typeof Moment;
}

/** Bundles an entry with the app's Vite configuration; each call of the result runs a fresh copy. */
async function bundle(entry: string): Promise<() => Bundled> {
  const result = (await build({
    configFile: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../vite.config.mjs'),
    logLevel: 'silent',
    plugins: [
      {
        name: 'moment-entry',
        resolveId: (id: string) => (id === ENTRY_ID ? `\0${ENTRY_ID}` : null),
        load: (id: string) => (id === `\0${ENTRY_ID}` ? entry : null)
      }
    ],
    build: {
      write: false,
      minify: false,
      modulePreload: false,
      rollupOptions: { input: ENTRY_ID }
    }
  })) as Rollup.RollupOutput;
  const [{ code }] = result.output;

  return () => {
    const target: { bundled?: Bundled } = {};
    new Function('target', code)(target);
    return target.bundled as Bundled;
  };
}

const locales = ['uk', 'de', 'fr', 'nl'].map((locale) => `import 'moment/locale/${locale}';`).join('\n');

describe.each([
  ['moment', `import moment from 'moment';\n${locales}\ntarget.bundled = { moment };`],
  [
    'moment with moment-timezone',
    `import moment from 'moment';\nimport momentTimezone from 'moment-timezone';\n${locales}\ntarget.bundled = { moment, momentTimezone };`
  ]
])('bundle of %s', (name, entry) => {
  let run: () => Bundled;

  beforeAll(async () => {
    run = await bundle(entry);
  }, 120_000);

  const load = (locale: string) => {
    const bundled = run();
    bundled.moment.locale(locale);
    return bundled;
  };

  it('formats relative dates in the selected language', () => {
    const { moment } = load('uk');

    expect(moment.locale()).toBe('uk');
    expect(moment().subtract(1, 'year').fromNow()).toBe('рік тому');
  });

  it.each([
    ['de', 'März'],
    ['fr', 'mars'],
    ['nl', 'maart']
  ])('formats month names in %s', (locale, month) => {
    const { moment } = load(locale);

    expect(moment('2024-03-01').format('MMMM')).toBe(month);
  });

  it.runIf(name.includes('timezone'))('gives moment-timezone the app moment and its language', () => {
    const { moment, momentTimezone } = load('uk');

    expect(momentTimezone).toBe(moment);
    expect(momentTimezone?.locale()).toBe('uk');
  });
});
