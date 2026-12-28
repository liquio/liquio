import { isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it('recognises the parser error for a body that is not valid JSON', () => {
    expect(isInvalidJsonBodyError(Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' }))).toBe(true);
  });

  it.each([
    ['another parser error', Object.assign(new Error('request entity too large'), { type: 'entity.too.large' })],
    ['a SyntaxError without a type', new SyntaxError('Unexpected token')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, error) => {
    expect(isInvalidJsonBodyError(error)).toBe(false);
  });
});
