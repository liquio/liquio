import Ajv from 'ajv';
import type { ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';

// Form schemas are written by users for ajv 6; these options and rewrites keep them working on ajv 8.

const NAME_MAPS = ['properties', 'patternProperties', 'definitions', '$defs', 'dependencies', 'dependentSchemas'];
const DATA_KEYWORDS = ['enum', 'const', 'default', 'examples'];
// ajv 8 does not know this alias of the draft-07 meta schema.
const SCHEMA_ALIAS = /^https?:\/\/json-schema\.org\/schema#?$/;

export const toLegacySchema = (schema: unknown): unknown => {
  if (Array.isArray(schema)) return schema.map(toLegacySchema);
  if (!schema || typeof schema !== 'object') return schema;

  return Object.fromEntries(
    Object.entries(schema)
      // ajv 8 rejects `id` (the draft-04 keyword, or a table column in `items`) and `nullable` without `type`;
      // ajv 6 ignored both.
      .filter(([key]) => key !== 'id')
      .filter(([key]) => key !== 'nullable')
      .filter(([key, value]) => !(key === '$schema' && SCHEMA_ALIAS.test(String(value))))
      .map(([key, value]) => {
        if (DATA_KEYWORDS.includes(key)) return [key, value];
        if (NAME_MAPS.includes(key) && value && typeof value === 'object' && !Array.isArray(value)) {
          return [key, Object.fromEntries(Object.entries(value).map(([name, sub]) => [name, toLegacySchema(sub)]))];
        }
        return [key, toLegacySchema(value)];
      }),
  );
};

// JSON pointer (`/a/0/b`) to the ajv 6 data path (`.a[0].b`).
const toDataPath = (instancePath: string): string =>
  instancePath
    .split('/')
    .slice(1)
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .map((segment) => {
      if (/^\d+$/.test(segment)) return `[${segment}]`;
      if (/^[a-z$_][a-z$_0-9]*$/i.test(segment)) return `.${segment}`;
      return `['${segment.replace(/'/g, "\\'")}']`;
    })
    .join('');

const toMessage = ({ keyword, message = '', params }: ErrorObject): string => {
  if (keyword === 'minLength') return `should NOT be shorter than ${params.limit} characters`;
  if (keyword === 'maxLength') return `should NOT be longer than ${params.limit} characters`;
  return message.replace(/^must\b/, 'should');
};

export const toLegacyErrors = (errors: ErrorObject[] | null | undefined) =>
  (errors || []).map((error) => ({ ...error, dataPath: toDataPath(error.instancePath), message: toMessage(error) }));

export default () => {
  const ajv = new Ajv({ strict: false, allErrors: true, ownProperties: true, unicodeRegExp: false, logger: false });
  addFormats(ajv, { mode: 'fast' });
  return ajv;
};
