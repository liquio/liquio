import { Sandbox } from '@liquio/back-core';

import { stripLegacySchemaId } from './legacy_schema_id';
import { DocumentValidatorService } from './index';
import { Keywords } from './keywords';
import { getConfig, getLog, setAppContext } from '../../lib/context';

setAppContext({ log: { save: jest.fn() } as any });

describe('stripLegacySchemaId', () => {
  beforeEach(() => {
    setAppContext({ config: { register: {} } });
    new Sandbox({ ...getConfig(), getLog });
    Keywords.init();
  });

  it('removes top level and nested schema ids', () => {
    const out = stripLegacySchemaId({
      id: 'root',
      type: 'object',
      properties: { a: { id: 'a', type: 'object', properties: { b: { id: 'b', type: 'string' } } } },
    });
    expect(out).toEqual({
      type: 'object',
      properties: { a: { type: 'object', properties: { b: { type: 'string' } } } },
    });
  });

  it('keeps a property named id and data keywords', () => {
    const input = {
      type: 'object',
      properties: { id: { type: 'string' }, x: { enum: [{ id: 'k' }], default: { id: 'd' } } },
    };
    expect(stripLegacySchemaId(input)).toEqual(input);
  });

  it('does not mutate the input', () => {
    const input = { id: 'root', type: 'object' };
    stripLegacySchemaId(input);
    expect(input.id).toBe('root');
  });

  it('lets the validator compile a schema with legacy id', async () => {
    const schema = {
      id: 'root',
      type: 'object',
      properties: { id: { type: 'string' }, p: { id: 'p', type: 'object', properties: { n: { type: 'number' } } } },
    };
    const validator = new DocumentValidatorService(schema, {}, {});
    const errors = await validator.check({ id: 'x', p: { n: 1 } }, false);
    expect(errors).toEqual([]);
  });
});
