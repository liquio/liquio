import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  config: {} as Record<string, string>,
  values: new Map<string, string>(),
}));
vi.mock('core/helpers/configLoader', () => ({ getConfig: () => mocks.config }));
vi.mock('helpers/storage', () => ({
  default: {
    getItem: (key: string) => mocks.values.get(key) ?? null,
    setItem: (key: string, value: string) => mocks.values.set(key, value),
    removeItem: (key: string) => mocks.values.delete(key),
  },
}));
vi.mock('password-generator', () => ({ default: () => 'sig' }));

let location: { pathname: string; search: string; origin: string } & Record<string, unknown>;

const run = async () => {
  vi.resetModules();
  const { startLogin } = await import('core/components/Auth/LoginScreen');
  await startLogin();
  return String(window.location);
};

const sha256b64 = async (value: string) => {
  const { base64UrlEncode } = await import('core/helpers/pkce');
  return base64UrlEncode(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  );
};

beforeEach(() => {
  mocks.values.clear();
  window.sessionStorage.clear();
  location = { pathname: '/', search: '', origin: 'https://cab.test' };
  vi.stubGlobal('location', location);
  Object.defineProperty(window, 'location', { value: location, writable: true, configurable: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LoginScreen PKCE', () => {
  it('adds the challenge to the id authorise redirect', async () => {
    mocks.config = { idAuthLink: 'https://id.test/authorise', clientId: 'liquio-portal' };
    const url = await run();
    expect(url).toContain('redirect_uri=');
    expect(url).toContain('client_id=liquio-portal');
    expect(url).toContain('state=sig');
    const challenge = /code_challenge=([A-Za-z0-9_-]{43})(&|$)/.exec(url)?.[1];
    expect(challenge).toBeDefined();
    expect(url).toContain('code_challenge_method=S256');
    const verifier = window.sessionStorage.getItem('pkceCodeVerifier')!;
    expect(await sha256b64(verifier)).toBe(challenge);
  });

  it('adds the challenge to the authLink redirect', async () => {
    mocks.config = {};
    const url = await run();
    expect(url).toMatch(/^\/redirect\/auth\?state=sig&code_challenge=[A-Za-z0-9_-]{43}&code_challenge_method=S256$/);
  });

  it('sends no challenge without WebCrypto', async () => {
    mocks.config = {};
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('crypto', undefined);
    const url = await run();
    expect(url).toBe('/redirect/auth?state=sig');
    expect(window.sessionStorage.getItem('pkceCodeVerifier')).toBeNull();
  });
});
