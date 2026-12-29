import { hasUnsafePathSegment } from '../../lib/document_data_keys';

// Fields that the cabinet writes next to an `address` control, by its `recordsTree`. The names come from
// `separatedRegister.ts` and `separatedRegisterMulti.ts` in front-core (`JsonSchema/elements/Address/components/schemas`):
// the lists must change together.
const COMMON_ADDRESS_FIELDS = ['street', 'building', 'isPrivateHouse', 'apt'];
const PLAIN_ADDRESS_FIELDS = ['region', 'district', 'city', ...COMMON_ADDRESS_FIELDS];
const TREE_ADDRESS_FIELDS = ['ATU', ...COMMON_ADDRESS_FIELDS];

export type SchemaObject = Record<string, unknown>;

/** A field that the cabinet writes next to the address controls of a schema object. */
export interface AddressField {
  /** Definition that the allow-list follows; undefined if anything below the field is accepted. */
  node: unknown;
  /** Every definition of the field; an empty one for a name that the cabinet adds itself. */
  definitions: unknown[];
  /** Address controls that the field belongs to, by name. */
  controls: Array<[string, SchemaObject]>;
  /** Definitions that `inject` entries at `<field>.<name>` put inside the field, by name. */
  inner: Map<string, unknown[]>;
}

/** Address field of a schema object by the written key, or undefined if no control writes it. */
export type AddressFieldReader = (properties: SchemaObject, key: string) => AddressField | undefined;

/** How a written path that goes through an address field is defined. */
export interface AddressPath {
  /** Schemas that define the path, one for each definition of its fields. */
  schemas: SchemaObject[];
  /** Address controls whose rules apply to the path, with their data paths. */
  controls: Array<{ path: string; node: SchemaObject }>;
}

export const hasOwn = (object: object, key: string): boolean => Object.prototype.hasOwnProperty.call(object, key);
export const isObject = (value: unknown): value is SchemaObject => value !== null && typeof value === 'object';
export const getProperties = (node: unknown): SchemaObject | undefined =>
  isObject(node) && isObject(node.properties) && !Array.isArray(node.properties) ? node.properties : undefined;

function getAddressFields(properties: SchemaObject): Map<string, AddressField> {
  const fields = new Map<string, AddressField>();
  const addresses = Object.entries(properties).filter(
    (entry): entry is [string, SchemaObject] => isObject(entry[1]) && entry[1].control === 'address',
  );

  for (const [name, control] of addresses) {
    if (typeof control.recordsTree !== 'boolean') {
      continue;
    }
    const own = new Set<string>();
    const add = (key: string, definition: unknown, node: unknown): void => {
      const field = fields.get(key) ?? { node, definitions: [], controls: [], inner: new Map<string, unknown[]>() };
      fields.set(key, field);
      field.definitions.push(definition);
      if (!own.has(key)) {
        own.add(key);
        field.controls.push([name, control]);
      }
    };

    // The cabinet prefixes the names when the object has several addresses, of any kind.
    for (const fieldName of control.recordsTree ? TREE_ADDRESS_FIELDS : PLAIN_ADDRESS_FIELDS) {
      add(addresses.length > 1 ? name + fieldName.charAt(0).toUpperCase() + fieldName.slice(1) : fieldName, {}, undefined);
    }

    // Fields that the template adds to the address.
    const injected = (Array.isArray(control.inject) ? control.inject : []).filter(
      (entry): entry is { position: string; control: SchemaObject } => typeof entry?.position === 'string' && isObject(entry.control),
    );
    const nextToControl = [control.properties, ...injected.filter((entry) => !entry.position.includes('.')).map((entry) => entry.control)];
    for (const definitions of nextToControl.filter(isObject)) {
      for (const [key, definition] of Object.entries(definitions)) {
        add(key, definition, definition);
      }
    }
    for (const entry of injected.filter(({ position }) => position.includes('.'))) {
      const [group] = entry.position.split('.');
      if (!own.has(group)) {
        continue;
      }
      const { inner } = fields.get(group);
      for (const [key, definition] of Object.entries(entry.control)) {
        inner.set(key, [...(inner.get(key) ?? []), definition]);
      }
    }
  }

  return fields;
}

/**
 * Create a reader that determines the address fields of a schema object once.
 * Use one reader per request: a large save writes many keys into the same object.
 * @returns Reader.
 */
export function createAddressFieldReader(): AddressFieldReader {
  const cache = new WeakMap<SchemaObject, Map<string, AddressField>>();

  return (properties, key) => {
    if (hasUnsafePathSegment(key)) {
      return undefined;
    }
    let fields = cache.get(properties);
    if (!fields) {
      fields = getAddressFields(properties);
      cache.set(properties, fields);
    }
    return fields.get(key);
  };
}

/**
 * Get the definitions of a written path that goes through an address field, as if the template defined the field there.
 * A field that the schema defines itself follows the schema only. Lists are not entered.
 * @param jsonSchema Template JSON schema.
 * @param path Dotted data path.
 * @param read Address field reader.
 * @returns Definitions, or undefined if the path does not go through an address field.
 */
export function getAddressPath(jsonSchema: unknown, path: string, read: AddressFieldReader): AddressPath | undefined {
  const segments = path.split('.');
  const levels: unknown[][] = [];
  const controls: AddressPath['controls'] = [];
  let isAddressPath = false;
  let nodes: unknown[] = [jsonSchema];
  let inner = new Map<string, unknown[]>();

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const next = [...(inner.get(segment) ?? [])];
    inner = new Map();

    for (const node of nodes) {
      const properties = getProperties(node);
      if (!properties) {
        continue;
      }
      if (hasOwn(properties, segment)) {
        next.push(properties[segment]);
        continue;
      }
      const field = read(properties, segment);
      if (!field) {
        continue;
      }
      isAddressPath = true;
      next.push(...field.definitions);
      controls.push(...field.controls.map(([name, node]) => ({ path: [...segments.slice(0, i), name].join('.'), node })));
      for (const [key, definitions] of field.inner) {
        inner.set(key, [...(inner.get(key) ?? []), ...definitions]);
      }
    }

    if (!next.length && !isAddressPath) {
      return undefined;
    }
    // Below the definitions the path is open, but the rules above it still apply.
    nodes = next.length ? next : [{}];
    levels.push(nodes);
  }

  if (!isAddressPath) {
    return undefined;
  }

  // Every definition of every segment is part of at least one schema.
  const schemas = Array.from({ length: Math.max(...levels.map((level) => level.length)) }, (_, variant) => {
    let child: SchemaObject | undefined;
    for (let i = levels.length - 1; i >= 0; i--) {
      const node = levels[i][Math.min(variant, levels[i].length - 1)];
      const definition = isObject(node) ? node : {};
      child = child ? { ...definition, properties: { [segments[i + 1]]: child } } : definition;
    }
    return { ...(jsonSchema as SchemaObject), properties: { [segments[0]]: child } };
  });

  return { schemas, controls };
}
