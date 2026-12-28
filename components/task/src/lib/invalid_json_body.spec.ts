import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it('is true for the JSON parser error', () => {
    expect(isInvalidJsonBodyError(Object.assign(new SyntaxError('x'), { type: 'entity.parse.failed' }))).toBe(true);
    expect(INVALID_JSON_BODY_MESSAGE).toBe('Invalid JSON body');
  });

  it.each([
    ['another parser error', Object.assign(new Error('x'), { type: 'entity.too.large' })],
    ['a SyntaxError without type', new SyntaxError('x')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('is false for %s', (_name, error) => {
    expect(isInvalidJsonBodyError(error)).toBe(false);
  });
});
