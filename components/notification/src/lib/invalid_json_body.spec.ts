import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it('recognises the JSON parser error', () => {
    expect(isInvalidJsonBodyError(Object.assign(new SyntaxError('bad'), { type: 'entity.parse.failed' }))).toBe(true);
    expect(INVALID_JSON_BODY_MESSAGE).toBe('Invalid JSON body');
  });

  it.each([
    ['another parser error', { type: 'entity.too.large' }],
    ['a SyntaxError without a type', new SyntaxError('Unexpected token')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, value) => {
    expect(isInvalidJsonBodyError(value)).toBe(false);
  });
});
