const NAME_MAPS = ['properties', 'patternProperties', 'definitions', '$defs', 'dependencies', 'dependentSchemas'];
const DATA_KEYWORDS = ['enum', 'const', 'default', 'examples'];

/**
 * Removes the draft-04 `id` schema identifier (unsupported by ajv 8) from a cloned schema.
 * Property names (keys of `properties` etc.) and data keywords are left untouched.
 * @param {any} schema JSON schema.
 * @returns {any} Schema copy without legacy `id` keywords.
 */
export function stripLegacySchemaId(schema: any): any {
  if (Array.isArray(schema)) {
    return schema.map((item) => stripLegacySchemaId(item));
  }
  if (!schema || typeof schema !== 'object') {
    return schema;
  }

  const result: any = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'id' && typeof value === 'string') {
      continue;
    }
    if (DATA_KEYWORDS.includes(key)) {
      result[key] = value;
    } else if (NAME_MAPS.includes(key) && value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = Object.fromEntries(Object.entries(value).map(([name, sub]) => [name, stripLegacySchemaId(sub)]));
    } else {
      result[key] = stripLegacySchemaId(value);
    }
  }
  return result;
}
