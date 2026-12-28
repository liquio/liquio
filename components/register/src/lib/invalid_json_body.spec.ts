import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid_json_body';

describe('isInvalidJsonBodyError', () => {
  it('recognises the JSON parser error', () => {
    expect(isInvalidJsonBodyError(Object.assign(new SyntaxError('boom'), { type: 'entity.parse.failed' }))).toBe(true);
  });

  it.each([
    ['another parser error', Object.assign(new Error('too large'), { type: 'entity.too.large' })],
    ['a SyntaxError without type', new SyntaxError('boom')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'entity.parse.failed'],
  ])('rejects %s', (_name, error) => {
    expect(isInvalidJsonBodyError(error)).toBe(false);
  });

  it('exports the client message', () => {
    expect(INVALID_JSON_BODY_MESSAGE).toBe('Invalid JSON body');
  });
});
