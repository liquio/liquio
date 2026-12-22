import { isIntBetween, isNullable, isOneOf, isPlainObject, isSafeObjectPath, isShortText, isText, isUuid } from './rules';

describe('rules', () => {
  it.each([1, '1', '10'])('accepts %p as an integer in range', (value) => {
    expect(isIntBetween(1, 10)(value)).toBe(true);
  });

  it.each([0, 11, 1.5, '1.0', '-1', '', ['1'], null])('rejects %p as an integer in range', (value) => {
    expect(isIntBetween(1, 10)(value)).toBe(false);
  });

  it('accepts a UUID of any version and rejects it inside an array', () => {
    expect(isUuid('00000000-0000-0000-0000-000000000000')).toBe(true);
    expect(isUuid(['00000000-0000-0000-0000-000000000000'])).toBe(false);
  });

  it('limits text', () => {
    expect(isText('a'.repeat(1000))).toBe(true);
    expect(isText('a\u0000')).toBe(false);
    expect(isShortText('😀'.repeat(255))).toBe(true);
    expect(isShortText('a'.repeat(256))).toBe(false);
  });

  it('checks nullable, object and listed values', () => {
    expect(isNullable(isText)(null)).toBe(true);
    expect(isPlainObject({})).toBe(true);
    expect([null, [], 'a'].some(isPlainObject)).toBe(false);
    expect(isOneOf(['a'])('a')).toBe(true);
    expect(isOneOf(['a'])(['a'])).toBe(false);
  });

  it.each(['report.pdf', 'dir/sub/my file.v1.pdf', 'a..b.pdf'])('accepts object path %p', (value) => {
    expect(isSafeObjectPath(value)).toBe(true);
  });

  it.each(['../other/file', 'a/../b', './a', '%2e%2e/file', '%2E./file', '..%2ffile', 'a\\..\\b', 'a%5cb', 'a?x', 'a#x', '.. ', 'a/.. ', '', 1])(
    'rejects object path %p',
    (value) => {
      expect(isSafeObjectPath(value)).toBe(false);
    },
  );
});
