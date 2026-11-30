# id-api

[![e2e coverage](https://codecov.io/gh/liquio/liquio/branch/main/graph/badge.svg?flag=id-api)](https://app.codecov.io/gh/liquio/liquio?flags%5B0%5D=id-api)

Identity provider — accounts, authentication, sessions. Issues the tokens
that every other API in the platform verifies. See the full system context
in [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Development

```bash
npm install

# run against TypeScript sources
npm start

# run compiled build
npm run build && npm run start:prod

# lint
npm run lint
npm run lint:fix

# tests
npm test
npm run test:coverage
npm run test:e2e

# database migrations
npm run migration-up
npm run migration-create --name <name>
npm run migration-down
```

## OAuth scope consent

`oauth.enforceScopeConsent` (default `false`) enables the explicit consent step for clients with `need_scope_approve`. When off, `/authorise/continue` records consent automatically as before and `/authorise/consent` returns 404. When on, `GET /authorise/continue` records nothing and redirects to `/authorise/consent` until the user approves.

id-front contract (needed before enabling the flag): `GET /authorise/consent` returns `{client_id, client_name, scope, csrf_token}`; the page then sends `POST /authorise/consent` with JSON `{decision: "approve" | "deny", csrf_token}` and follows the returned `redirect`.

## Service dependencies

From the [C4 diagram](../../ARCHITECTURE.md#c4-container-diagram):

- `id-front` → `id-api` (login UI calls this service)
- `admin-api`, `cabinet-api`, `task`, `event` → `id-api` (verify auth tokens)
- `id-api` → `sign-tool` (uses signature operations)
- `id-api` → `notification` (sends notifications)
- `notification` → `id-api` (looks up users)
- `id-api` → PostgreSQL (`id` database), Redis/Dragonfly

## Authentication providers

- LDAP / Active Directory login, access groups and unit mapping: [docs/ldap.md](docs/ldap.md)

## Authorization code redirect URI and PKCE

Authorization codes are bound to the exact callback supplied at authorization.
Clients must send that same `redirect_uri` when exchanging a code. PKCE is
optional; when supplied, only `S256` with a 43-character base64url challenge is
accepted, and the matching `code_verifier` is required at token exchange.

Run migration `20261019000000-bind-authorization-code-redirect-pkce.js` before
starting the updated id-api. It invalidates outstanding authorization codes
because their original callback and PKCE binding cannot be recovered. Users
with an in-progress login must start again; existing access and refresh tokens
are unaffected. Configure `auth.authRedirectUrl` in task, admin-api and
cabinet-api to match the frontend callback exactly, including the path and
trailing slash. Deploy updated token clients before id-api so they send
`redirect_uri`. Test/debug codes use `oauth.defaults.redirect_uri[0]`.

### Requiring PKCE

A client is public unless its `need_secret` is `true`. By default PKCE stays optional.
With `oauth.requirePkceForPublicClients: true` (default `false`):

- an authorization request without an `S256` `code_challenge` from a client that requires PKCE is rejected with 400 `invalid_request`;
- a code without a challenge is never issued or exchanged for such a client;
- a wrong or missing `code_verifier` gets 401.

`oauth.requirePkceForClients` lists **additional** confidential clients whose codes go through a browser.
The default portal client (`oauth.defaults.client_id`) is always PKCE-bound even though it is confidential,
because its codes go through the browser. Setting the list never removes it, and `[]` does not exempt it:
the only way to stop requiring PKCE for it is to switch `requirePkceForPublicClients` off.
Other unlisted confidential clients are unchanged and PKCE stays optional for them.

With the setting on, a direct id-front login (`/authorise/continue` with no prior `/authorise`) does not
issue a code: GET requests are redirected to `oauth.defaults.redirect_uri[0]` without `code` or `state`, and the
client application starts a PKCE authorization. `/relogin` passes `code_challenge` and `code_challenge_method`
through to the sign-in page. The test/debug code routes are unchanged. Browser PKCE needs HTTPS (Web Crypto is
available only in secure contexts).

## Bundled portal client (`liquio-portal`)

The default client (`oauth.defaults.client_id`) is confidential: id-api verifies `client_secret` at `/oauth/token` for
code exchange and refresh. Its secret is the **dedicated** `oauth.defaults.client_secret`, which task
(`auth.LiquioId.clientSecret`), cabinet-api (same) and admin-api (`auth.clientSecret`) must send.

`oauth.defaults.client_secret` must never be an `oauth.secret_key` entry: those are all-scope Basic service credentials
(while `basic_auth.allowLegacySharedSecret` isn't `false`) and must not be handed to the callers. Generate it
separately (`openssl rand -hex 32`). Without a valid value the portal stays public and id-api logs an error.

`oauth.defaults.need_secret`:

- new rows default to `true` (confidential only when `client_secret` is valid);
- when the key is set, the row is updated on startup, but it is made confidential only when its stored secret equals `client_secret`;
- when it is absent, an existing row's `need_secret` isn't changed;
- `false` makes the portal a public client.

While the row is public, id-api copies `client_secret` into it on startup (it isn't verified while public). A
confidential row's secret is never changed from config; to rotate it, set `need_secret: false`, update the callers and
`client_secret`, then set it back to `true`.

Log events:

| Event | Meaning and action |
| --- | --- |
| `default-client-secret-updated` | The public row's secret was synced from `client_secret`. No action. |
| `default-client-need-secret-updated` | The row's `needSecret` was switched to true or false. |
| `default-client-not-made-confidential` | Reason `secret-not-configured`: set `client_secret`. `secret-is-service-key`: use a separate value. `secret-mismatch`: the stored secret differs; set `need_secret: false`, restart, then set it back to `true`. |
| `default-client-secret-mismatch` | A confidential row's secret differs from `client_secret`. Not changed automatically; rotate as described above. |
| `client-secret-not-verified` | A public client with a stored secret called `/oauth/token` with a wrong (`mismatch`) or absent (`missing`) secret. |

The portal also requires PKCE when `requirePkceForPublicClients` is on, because a client secret doesn't protect against
an injected code. Apps that use `liquio-portal` must send its secret; give third-party apps their own client.

## E2E infrastructure

`npm run test:e2e` (`jest.e2e.config.js`) runs `tests/**/*.e2e-spec.ts` against the real app and enforces coverage of at least 80% statements and lines. Docker is required: Postgres, Redis, Dex and OpenLDAP are started through testcontainers. Postgres can instead be an external database when the `DB_*` variables are set. Upstream services (sign-tool, notify and others) are mocked with `nock`. Use `--runInBand --forceExit` for a stable run.
