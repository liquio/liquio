import { isInvalidJsonBodyError } from './invalid-json-body';

describe('isInvalidJsonBodyError', () => {
  it('recognises the parser error', () => {
    const error = Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' });

    expect(isInvalidJsonBodyError(error)).toBe(true);
  });

  it.each([
    ['a body over the limit', Object.assign(new Error('too large'), { type: 'entity.too.large' })],
    ['a SyntaxError without type', new SyntaxError('Unexpected token')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, value) => {
    expect(isInvalidJsonBodyError(value)).toBe(false);
  });
});
