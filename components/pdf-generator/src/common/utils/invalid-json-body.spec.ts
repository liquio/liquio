import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid-json-body';

describe('isInvalidJsonBodyError', () => {
  it('recognises the JSON parser error', () => {
    const error = Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' });

    expect(isInvalidJsonBodyError(error)).toBe(true);
    expect(INVALID_JSON_BODY_MESSAGE).toBe('Invalid JSON body');
  });

  it.each([
    ['another parser error', { type: 'entity.too.large' }],
    ['a SyntaxError without type', new SyntaxError('Unexpected token')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, error) => {
    expect(isInvalidJsonBodyError(error)).toBe(false);
  });
});
