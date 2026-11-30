import crypto from 'node:crypto';

import OAuth2Server from '@node-oauth/oauth2-server';

import { Models } from '../models';
import { OAuthModel, isPkceRequiredFor, isPublicClient, resolvePkceRequiredClientIds } from './oauth_model';

jest.mock('../models', () => ({
  Models: {
    model: jest.fn(),
    db: { transaction: jest.fn((callback) => callback({ LOCK: { UPDATE: 'UPDATE' } })) },
  },
}));
jest.mock('../services', () => ({ Services: { service: jest.fn() } }));
jest.mock('@liquio/back-core', () => ({ Log: { getInstance: () => ({ save: jest.fn() }) } }));

const redirectUri = 'https://cabinet.example/callback/';
const verifier = 'a'.repeat(43);
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const client = {
  id: 'cabinet',
  clientId: 'cabinet',
  secret: 'secret',
  need_secret: true,
  redirectUri: [redirectUri, 'https://cabinet.example/other/'],
  grants: ['authorization_code'],
};

describe('OAuth authorization code bindings', () => {
  let model: OAuthModel;
  let server: OAuth2Server;
  let rows: Map<string, any>;
  let createToken: jest.Mock;

  beforeEach(() => {
    rows = new Map();
    createToken = jest.fn().mockResolvedValue({});
    (Models.model as jest.Mock).mockImplementation((name) => {
      if (name === 'authCode')
        return {
          create: jest.fn(async (row) => {
            rows.set(row.code, { ...row });
            return row;
          }),
          findOne: jest.fn(async ({ where }) => (rows.has(where.code) ? { dataValues: { ...rows.get(where.code) } } : null)),
          destroy: jest.fn(async ({ where }) => Number(rows.delete(where.code))),
        };
      if (name === 'user') return { findOne: jest.fn(async () => ({ dataValues: { authorizationVersion: 0 } })) };
      if (name === 'client') return { findOne: jest.fn(async () => ({ dataValues: { ...client } })) };
      if (name === 'accessToken' || name === 'refreshToken') return { create: createToken };
      throw new Error(`Unexpected model ${name}`);
    });
    model = new OAuthModel();
    server = new OAuth2Server({ model });
  });

  const issue = (pkce = true) =>
    model.saveAuthorizationCode(
      {
        authorizationCode: 'code',
        expiresAt: new Date(Date.now() + 60000),
        redirectUri,
        scope: ['profile'],
        ...(pkce ? { codeChallenge: challenge, codeChallengeMethod: 'S256' } : {}),
      },
      client,
      { id: 'user' },
    );

  const exchange = (overrides = {}) =>
    server.token(
      new OAuth2Server.Request({
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': '200' },
        query: {},
        body: {
          grant_type: 'authorization_code',
          client_id: client.id,
          client_secret: client.secret,
          code: 'code',
          redirect_uri: redirectUri,
          code_verifier: verifier,
          ...overrides,
        },
      }),
      new OAuth2Server.Response(),
    );

  it('round-trips the selected callback, scope and S256 bindings', async () => {
    const saved = await issue();
    const bindings = { authorizationCode: 'code', redirectUri, scope: ['profile'], codeChallenge: challenge, codeChallengeMethod: 'S256' };
    expect(saved).toMatchObject(bindings);
    expect(await model.getAuthorizationCode('code')).toMatchObject(bindings);
  });

  it('issues tokens for valid bindings and rejects reuse', async () => {
    await issue();
    expect(await exchange()).toMatchObject({ accessToken: expect.any(String), refreshToken: expect.any(String) });
    await expect(exchange()).rejects.toMatchObject({ name: 'invalid_grant' });
    expect(createToken).toHaveBeenCalledTimes(2);
  });

  it.each([
    { code_verifier: undefined },
    { code_verifier: 'b'.repeat(43) },
    { redirect_uri: undefined },
    { redirect_uri: client.redirectUri[1] },
    { redirect_uri: '/' },
  ])('rejects missing or changed bindings: %p', async (overrides) => {
    await issue();
    await expect(exchange(overrides)).rejects.toBeDefined();
    expect(createToken).not.toHaveBeenCalled();
    expect(rows.has('code')).toBe(false);
  });

  it('supports authorization codes without PKCE while enforcing the callback', async () => {
    await issue(false);
    await expect(exchange({ code_verifier: undefined })).resolves.toHaveProperty('accessToken');
  });

  it('allows only one simultaneous exchange', async () => {
    await issue();
    const results = await Promise.allSettled([exchange(), exchange()]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(createToken).toHaveBeenCalledTimes(2);
  });

  it.each([{ clientId: 'other-client' }, { expires: new Date(0) }, { redirectUri: null }])('rejects unusable codes: %p', async (changes) => {
    await issue();
    Object.assign(rows.get('code'), changes);
    await expect(exchange()).rejects.toMatchObject({ name: 'invalid_grant' });
    expect(createToken).not.toHaveBeenCalled();
  });

  it.each([
    { redirectUri: undefined },
    { codeChallenge: challenge },
    { codeChallengeMethod: 'S256' },
    { codeChallenge: challenge, codeChallengeMethod: 'plain' },
    { codeChallenge: 'short', codeChallengeMethod: 'S256' },
  ])('rejects incomplete or unsupported bindings at issuance: %p', async (overrides) => {
    await expect(
      model.saveAuthorizationCode({ authorizationCode: 'code', expiresAt: new Date(), redirectUri, scope: [], ...overrides } as any, client, {
        id: 'user',
      }),
    ).rejects.toMatchObject({ name: 'invalid_request' });
    expect(rows.size).toBe(0);
  });

  it('reports revocation failure when no code row was deleted', async () => {
    expect(await model.revokeAuthorizationCode({ authorizationCode: 'missing' } as any)).toBe(false);
  });
});

describe('requirePkceForPublicClients', () => {
  const publicClient = { ...client, id: 'public', clientId: 'public', need_secret: false, secret: 'unused' };
  let rows: Map<string, any>;
  let clientRow: any;
  let required: boolean;
  let listed: string[];
  let model: OAuthModel;
  let server: OAuth2Server;

  beforeEach(() => {
    rows = new Map();
    required = true;
    listed = [];
    clientRow = publicClient;
    (Models.model as jest.Mock).mockImplementation((name) => {
      if (name === 'authCode')
        return {
          create: jest.fn(async (row) => {
            rows.set(row.code, { ...row });
            return row;
          }),
          findOne: jest.fn(async ({ where }) => (rows.has(where.code) ? { dataValues: { ...rows.get(where.code) } } : null)),
          destroy: jest.fn(async ({ where }) => Number(rows.delete(where.code))),
        };
      if (name === 'user') return { findOne: jest.fn(async () => ({ dataValues: { authorizationVersion: 0 } })) };
      if (name === 'client') return { findOne: jest.fn(async () => ({ dataValues: { ...clientRow } })) };
      if (name === 'accessToken' || name === 'refreshToken') return { create: jest.fn().mockResolvedValue({}) };
      throw new Error(`Unexpected model ${name}`);
    });
    model = new OAuthModel({ isPkceRequiredForPublicClients: () => required, pkceRequiredClientIds: () => listed });
    server = new OAuth2Server({ model });
  });

  const issue = (c: any, pkce: boolean) =>
    model.saveAuthorizationCode(
      {
        authorizationCode: 'code',
        expiresAt: new Date(Date.now() + 60000),
        redirectUri,
        scope: ['profile'],
        ...(pkce ? { codeChallenge: challenge, codeChallengeMethod: 'S256' } : {}),
      },
      c,
      { id: 'user' },
    );

  const exchange = (c: any, overrides = {}) =>
    server.token(
      new OAuth2Server.Request({
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': '200' },
        query: {},
        body: {
          grant_type: 'authorization_code',
          client_id: c.id,
          client_secret: c.secret,
          code: 'code',
          redirect_uri: redirectUri,
          ...overrides,
        },
      }),
      new OAuth2Server.Response(),
    );

  const seedRow = () =>
    rows.set('code', {
      code: 'code',
      userId: 'user',
      clientId: 'x',
      expires: new Date(Date.now() + 60000),
      scope: [],
      redirectUri,
      authorizationVersion: 0,
    });

  it('rejects a public client without a challenge', async () => {
    await expect(issue(publicClient, false)).rejects.toBeInstanceOf(OAuth2Server.InvalidRequestError);
    expect(rows.size).toBe(0);
  });

  it('saves and exchanges a public client code with a challenge', async () => {
    await issue(publicClient, true);
    await expect(exchange(publicClient, { code_verifier: verifier })).resolves.toHaveProperty('accessToken');
  });

  it('does not require PKCE from an unlisted confidential client', async () => {
    clientRow = client;
    await issue(client, false);
    await expect(exchange(client)).resolves.toHaveProperty('accessToken');
  });

  it('requires PKCE from a listed confidential client', async () => {
    listed = [client.clientId];
    await expect(issue(client, false)).rejects.toBeInstanceOf(OAuth2Server.InvalidRequestError);
  });

  it('exchanges a listed confidential client code with secret and verifier', async () => {
    listed = [client.clientId];
    clientRow = client;
    await issue(client, true);
    await expect(exchange(client, { code_verifier: verifier })).resolves.toHaveProperty('accessToken');
  });

  it('refuses to exchange a public code without a challenge', async () => {
    seedRow();
    await expect(exchange(publicClient)).rejects.toBeInstanceOf(OAuth2Server.InvalidGrantError);
  });

  it('refuses to exchange a listed confidential code without a challenge', async () => {
    listed = [client.clientId];
    clientRow = client;
    seedRow();
    await expect(exchange(client)).rejects.toBeInstanceOf(OAuth2Server.InvalidGrantError);
  });

  it('keeps the old behaviour while the setting is off', async () => {
    required = false;
    await issue(publicClient, false);
    await expect(exchange(publicClient)).resolves.toHaveProperty('accessToken');
  });

  it('isPublicClient', () => {
    expect([false, undefined, null].map((need_secret) => isPublicClient({ need_secret }))).toEqual([true, true, true]);
    expect(isPublicClient({ need_secret: true })).toBe(false);
  });

  it('isPkceRequiredFor', () => {
    expect(isPkceRequiredFor({ clientId: 'a', need_secret: true }, ['a'])).toBe(true);
    expect(isPkceRequiredFor({ clientId: 'a', need_secret: true }, ['b'])).toBe(false);
  });

  it('resolvePkceRequiredClientIds always includes the default client', () => {
    const defaults = { client_id: 'liquio-portal' };
    expect(resolvePkceRequiredClientIds({ defaults })).toEqual(['liquio-portal']);
    expect(resolvePkceRequiredClientIds({ defaults, requirePkceForClients: ['partner-app'] })).toEqual(['liquio-portal', 'partner-app']);
    expect(resolvePkceRequiredClientIds({ defaults, requirePkceForClients: [] })).toEqual(['liquio-portal']);
    expect(resolvePkceRequiredClientIds({ defaults, requirePkceForClients: ['a', 'a', 1, '', 'liquio-portal'] })).toEqual(['liquio-portal', 'a']);
    expect(resolvePkceRequiredClientIds({ requirePkceForClients: ['a'] })).toEqual(['a']);
  });
});
