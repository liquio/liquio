import { InvalidTokenError, jwtDecode } from 'jwt-decode';
import { describe, expect, it } from 'vitest';

const base64Url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

const makeToken = (payload: unknown) => `${base64Url({ alg: 'HS256', typ: 'JWT' })}.${base64Url(payload)}.signature`;

// The same call shapes as Auth (onFocus: userId comparison) and the admin Workflow page (iat for
// the session timer) rely on.
describe('jwt-decode as used for session tokens', () => {
  it('returns the userId claim used to detect a user switch in another tab', () => {
    const { userId } = jwtDecode<{ userId?: string }>(makeToken({ userId: 'user-1', iat: 1700000000 }));

    expect(userId).toBe('user-1');
  });

  it('returns the numeric iat claim used for the session lifetime timer', () => {
    const { iat } = jwtDecode<{ iat: number }>(makeToken({ userId: 'user-1', iat: 1700000000 }));

    expect(iat).toBe(1700000000);
  });

  it('decodes non-ASCII claims', () => {
    const payload = { userId: 'u', name: 'Іван' };
    const token = `${base64Url({ alg: 'none' })}.${btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/=+$/, '')}.s`;

    expect(jwtDecode<{ name: string }>(token).name).toBe('Іван');
  });

  it('throws for a malformed token so callers can catch it', () => {
    expect(() => jwtDecode('not-a-token')).toThrow();
    expect(() => jwtDecode('')).toThrow();
  });

  it('decodes a base64url payload that uses the url-safe alphabet', () => {
    const segment = base64Url({ userId: '???>>>' });

    expect(segment).toMatch(/[-_]/);
    expect(jwtDecode<{ userId: string }>(`h.${segment}.s`).userId).toBe('???>>>');
  });

  it('decodes payload segments with missing padding', () => {
    const twoCharRemainder = base64Url({ userId: 'abc' });
    const threeCharRemainder = base64Url({ userId: 'a' });

    expect(twoCharRemainder.length % 4).toBe(2);
    expect(threeCharRemainder.length % 4).toBe(3);
    expect(jwtDecode<{ userId: string }>(`h.${twoCharRemainder}.s`).userId).toBe('abc');
    expect(jwtDecode<{ userId: string }>(`h.${threeCharRemainder}.s`).userId).toBe('a');
  });

  it('passes extra claims through untouched', () => {
    const payload = { userId: 'user-1', iat: 1700000000, exp: 1700003600, unitIds: [1, 2] };

    expect(jwtDecode(makeToken(payload))).toEqual(payload);
  });

  it('throws InvalidTokenError for a malformed token', () => {
    const header = base64Url({ alg: 'HS256', typ: 'JWT' });

    expect(() => jwtDecode('not-a-token')).toThrow(InvalidTokenError);
    expect(() => jwtDecode('a.%%%.c')).toThrow(InvalidTokenError);
    expect(() => jwtDecode(`${header}.${btoa('not json').replace(/=+$/, '')}.s`)).toThrow(InvalidTokenError);
  });
});
