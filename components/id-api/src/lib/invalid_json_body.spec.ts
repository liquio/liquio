import { isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it("recognises the JSON parser's error", () => {
    const error = Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' });

    expect(isInvalidJsonBodyError(error)).toBe(true);
  });

  it.each([
    ['a body over the limit', { type: 'entity.too.large' }],
    ['a SyntaxError without a type', new SyntaxError('Unexpected token')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, value) => {
    expect(isInvalidJsonBodyError(value)).toBe(false);
  });
});
