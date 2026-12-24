// Prints the gaps between the locale files of each front. Run it through `translation.sh`.
// Needs no installed packages: Node strips the types of the locale files itself.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FRONT_CORE = join(ROOT, 'packages/front-core');
const CORE_DIR = join(FRONT_CORE, 'translation');
const ADMIN_DIR = join(ROOT, 'components/admin-front/src/application/translation');
const ID_DIR = join(ROOT, 'components/id-front/src/variables/translations');

const SHARED_LOCALES = ['en-GB', 'de-DE', 'fr-FR', 'nl-NL', 'uk-UA'];
// admin-front has a file of its own only for some locales; these must be there.
const ADMIN_OWN_LOCALES = ['uk-UA'];
const LOCALE_FILE = /^([a-z]{2}-[A-Z]{2})\.ts$/;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('core/')) return nextResolve(specifier, context);

    const path = `${specifier.slice('core/'.length).replace(/\.[jt]s$/, '')}.ts`;
    return { url: pathToFileURL(join(FRONT_CORE, path)).href, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.ts')) return nextLoad(url, context);

    // Stated explicitly, so that no `package.json` can turn a locale file into CommonJS.
    return { format: 'module-typescript', source: readFileSync(fileURLToPath(url)), shortCircuit: true };
  },
});

class LocaleError extends Error {
  constructor(file, cause) {
    super(`Missing or unreadable locale file: ${relative(ROOT, file)} (${cause.message})`);
  }
}

function flattenLeaves(value, prefix = '', out = new Map()) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flattenLeaves(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
  }

  out.set(prefix, value);
  return out;
}

async function loadLocale(file) {
  try {
    const { default: texts } = await import(pathToFileURL(file).href);
    if (!texts || typeof texts !== 'object') throw new Error('no default export object');
    return flattenLeaves(texts);
  } catch (error) {
    throw new LocaleError(file, error);
  }
}

async function loadFrontCore() {
  const locales = new Map();
  for (const locale of SHARED_LOCALES) {
    locales.set(locale, await loadLocale(join(CORE_DIR, `${locale}.ts`)));
  }
  return locales;
}

// As at run time, a file of the app replaces the front-core one, which it extends itself: a section
// that doesn't extend it drops keys.
async function loadAdminFront(frontCore) {
  const locales = new Map(frontCore);
  for (const locale of SHARED_LOCALES) {
    const file = join(ADMIN_DIR, `${locale}.ts`);
    if (ADMIN_OWN_LOCALES.includes(locale) || existsSync(file)) {
      locales.set(locale, await loadLocale(file));
    }
  }
  return locales;
}

// The files present, plus those `index.ts` imports, so that a missing one is noticed.
function listIdFrontLocales() {
  const index = join(ID_DIR, 'index.ts');
  let imported;
  let present;

  try {
    imported = [...readFileSync(index, 'utf8').matchAll(/from\s+['"]\.\/([a-z]{2}-[A-Z]{2})['"]/g)];
    present = readdirSync(ID_DIR).map((name) => LOCALE_FILE.exec(name)).filter(Boolean);
  } catch (error) {
    throw new LocaleError(index, error);
  }

  const names = [...new Set([...imported, ...present].map((match) => match[1]))].sort();
  return ['en-GB', ...names.filter((name) => name !== 'en-GB')];
}

async function loadIdFront() {
  const locales = new Map();
  for (const locale of listIdFrontLocales()) {
    locales.set(locale, await loadLocale(join(ID_DIR, `${locale}.ts`)));
  }
  return locales;
}

function formatCell(value) {
  if (value === undefined) return '';

  return String(value)
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function formatBlock(locales) {
  const columns = [...locales.values()];
  const paths = [...new Set(columns.flatMap((texts) => [...texts.keys()]))].sort();
  const rows = paths
    .filter((path) => columns.some((texts) => !texts.has(path)))
    .map((path) => [path, ...columns.map((texts) => formatCell(texts.get(path)))].join('|'));

  return [['path', ...locales.keys()].join('|'), ...rows].join('\n');
}

async function main() {
  const quiet = process.argv.includes('--quiet');

  // Everything is loaded before anything is printed, so a failure leaves no partial report.
  const frontCore = await loadFrontCore();
  const sets = [
    ['front-core', frontCore],
    ['admin-front', await loadAdminFront(frontCore)],
    ['id-front', await loadIdFront()],
  ];

  sets.forEach(([name, locales], index) => {
    if (index > 0) console.log('');
    if (!quiet) console.error(`Set: ${name}`);
    console.log(formatBlock(locales));
  });
}

main().catch((error) => {
  console.error(error instanceof LocaleError ? error.message : error);
  process.exitCode = 1;
});
