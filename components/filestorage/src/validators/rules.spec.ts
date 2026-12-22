import { isFlag, isIntBetween, isNullable, isPlainObject, isShortText, isText, isUuid } from './rules';

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

describe('validation rules', () => {
  it.each([1, 10, '1', '10', '0005'])('isIntBetween accepts %p', (value) => {
    expect(isIntBetween(1, 10)(value)).toBe(true);
  });

  it.each([0, 11, 1.5, '0', '11', '-1', '1.5', '10abc', '', ' 1', '1'.repeat(17), ['1'], null, undefined, true])(
    'isIntBetween rejects %p',
    (value) => {
      expect(isIntBetween(1, 10)(value)).toBe(false);
    },
  );

  it('isUuid accepts any version in either case', () => {
    expect([UUID, UUID.toUpperCase(), '00000000-0000-0000-0000-000000000000'].every(isUuid)).toBe(true);
  });

  it.each(['abc', `${UUID}x`, [UUID], 1, undefined])('isUuid rejects %p', (value) => {
    expect(isUuid(value)).toBe(false);
  });

  it('isText rejects NUL characters and non-strings', () => {
    expect(isText('a b')).toBe(true);
    expect([isText('a\u0000'), isText(['a']), isText(1)]).toEqual([false, false, false]);
  });

  it('isShortText counts characters up to 255', () => {
    expect(isShortText('😀'.repeat(255))).toBe(true);
    expect([isShortText('a'.repeat(256)), isShortText('\u0000'), isShortText(['a'])]).toEqual([false, false, false]);
  });

  it('isNullable also accepts null', () => {
    const rule = isNullable(isText);

    expect([rule(null), rule('a'), rule(1), rule(undefined)]).toEqual([true, true, false, false]);
  });

  it('isFlag accepts only true and false strings', () => {
    expect([isFlag('true'), isFlag('false')]).toEqual([true, true]);
    expect(['TRUE', '1', '', true, ['true']].some(isFlag)).toBe(false);
  });

  it('isPlainObject rejects arrays, null and scalars', () => {
    expect(isPlainObject({ a: 1 })).toBe(true);
    expect([null, [], 'a', 1].some(isPlainObject)).toBe(false);
  });
});
