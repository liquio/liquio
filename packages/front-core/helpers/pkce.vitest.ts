import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  base64UrlEncode,
  createPkcePair,
  storePkceVerifier,
  takePkceVerifier,
} from 'core/helpers/pkce';

const sha256 = async (value: string) =>
  new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('pkce helper', () => {
  it('matches the RFC 7636 Appendix B vector', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    expect(base64UrlEncode(await sha256(verifier))).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('creates a 43-char verifier and challenge', async () => {
    const pair = await createPkcePair();
    expect(pair?.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pair?.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(base64UrlEncode(await sha256(pair!.codeVerifier))).toBe(pair!.codeChallenge);
  });

  it('returns null without WebCrypto subtle', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto), subtle: undefined });
    expect(await createPkcePair()).toBeNull();
  });

  it('take returns the stored value once', () => {
    expect(storePkceVerifier('abc')).toBe(true);
    expect(takePkceVerifier()).toBe('abc');
    expect(takePkceVerifier()).toBeNull();
  });

  it('store returns false when sessionStorage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(storePkceVerifier('abc')).toBe(false);
  });
});
