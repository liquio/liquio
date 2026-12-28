import { isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it("should recognise the JSON parser's error", () => {
    expect(isInvalidJsonBodyError(Object.assign(new SyntaxError('x'), { type: 'entity.parse.failed' }))).toBe(true);
  });

  it.each([
    ['a too large body', Object.assign(new Error('x'), { type: 'entity.too.large' })],
    ['a SyntaxError without type', new SyntaxError('x')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('should not recognise %s', (_name, value) => {
    expect(isInvalidJsonBodyError(value)).toBe(false);
  });
});
