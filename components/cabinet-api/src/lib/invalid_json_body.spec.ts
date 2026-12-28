import { isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it("recognises the JSON parser's error", () => {
    expect(isInvalidJsonBodyError(Object.assign(new SyntaxError('bad'), { type: 'entity.parse.failed' }))).toBe(true);
  });

  it.each([
    ['another parser error', Object.assign(new Error('too large'), { type: 'entity.too.large' })],
    ['a SyntaxError without type', new SyntaxError('bad')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, error) => {
    expect(isInvalidJsonBodyError(error)).toBe(false);
  });
});
