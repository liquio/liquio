# register

[![e2e coverage](https://codecov.io/gh/liquio/liquio/branch/main/graph/badge.svg?flag=register)](https://app.codecov.io/gh/liquio/liquio?flags%5B0%5D=register)

Registry / reference-data storage service: structured records, search,
import/export. See the full system context in
[ARCHITECTURE.md](../../ARCHITECTURE.md).

## Development

```bash
npm install

# run against TypeScript sources
npm run start:ts
npm run start:dev

# run compiled build
npm run build && npm start

# lint
npm run lint
npm run lint:fix

# tests
npm test
npm run test:e2e

# database migrations
npm run migration-up
npm run migration-clear
npm run migration-generate --name <name>
```

## Record security flags

`allow_see_all_records`, `disable_fields_rules` and `allow_tokens` (query/body of `GET /records`, `POST /records-by-post`, `POST /records/filter`) are honoured only for Basic users listed in `auth.trustedCallers`. For every other caller they are ignored (logged as `ignored-untrusted-security-flags`) and the effective tokens come from `auth.userAllowTokens[user]` (default `[]`). `GET /records/:id` and `GET /records/search` also use only the server-side tokens for untrusted callers. An empty or missing `trustedCallers` ignores all flags; a malformed `userAllowTokens`/`trustedCallers` fails the request with 500. Set `trustedCallers` (e.g. the task service Basic user) before deploying. The compose template (`config-templates/register/auth.json`) and the Helm chart trust the `register` Basic user that `scripts/init.sh` gives to task, admin-api and event.

`GET /records/:id/history` and `GET /keys/:id/history` apply the key access mode, the row `allow_tokens`, column tokens and `responseFields` to every history snapshot for callers not in `auth.trustedCallers` (encrypted snapshots are returned with empty data, search strings are dropped, and `record_data_like` on a field the caller cannot read gives 403). Pages that mix keys (`GET /records`, `POST /records/filter`) check and project each record with its own key and return 403 for the whole page if any key is not readable.

**Sorting.** `sort` (query on `GET /records`, body on `POST /records-by-post` and `POST /records/filter`) accepts `{ <field>: 'asc'|'desc' }` where `<field>` is one of `id`, `register_id`, `key_id`, `created_at`, `updated_at`, `created_by`, `updated_by`, `search_string`, `search_string_2`, `search_string_3`, or a `data.<path>` (segments `[a-zA-Z0-9_-]+`), up to 20 entries; `sort=null` disables ordering. Anything else returns 400 `Invalid sort parameter.`

For untrusted callers `GET /records/:id` also enforces key readability (`accessMode`), `auth.limitedAccess` keys, the row `allow_tokens` (403 on no overlap), then column `allowTokens` and `responseFields`; the signature is verified on the original data first and any policy error returns 500 without data. Responses of `POST /records`, `PUT` and `PATCH /records/:id` are projected the same way. With `auth.strict: true`, writes by a caller outside `auth.trustedCallers` are also checked against the row `allow_tokens` (off by default because existing clients may write token-restricted rows; behaviour is unchanged with `strict` off and for trusted callers):
- **Existing rows** (`PATCH /records/:id`, `PUT /records/:id`, and the by-id and `updateByDataField` updates of `POST /records/bulk`): the row must be public or share a token with `auth.userAllowTokens[user]`. The check is part of the write itself. `PATCH` and `PUT` return 403 for a foreign and for a missing row alike, and nothing is written (no history row, no afterhandlers). `POST /records/bulk` skips such rows and does not count them in `updatedRecords`. `DELETE /records/:id` and `DELETE /records/bulk` are already refused for untrusted callers in strict mode (destructive routes need `trustedCallers`).
- **Row tokens in the request** (`allowTokens` on `POST /records`, `PUT /records/:id` and `POST /records/bulk`): every token must be one the caller holds in `auth.userAllowTokens[user]`, otherwise 403 (`POST /records/bulk` refuses the whole request before writing anything). An update may also not drop tokens the row already carries: the new list must contain all of them (re-sending the same list or omitting `allowTokens` is fine), otherwise 403. It is refused rather than silently ignored, because ignoring would change who can see the row without telling the caller. A bulk update that sends no `allowTokens` keeps the row tokens (instead of resetting them to public) for these callers.
- **Patchable paths** (`PATCH /records/:id`, always on, for every caller including trusted ones and regardless of `strict`): only `properties[].path` equal to `data` or starting with `data.` is accepted. Any other path (`key_id`, `id`, `meta`, `allow_tokens`, `created_by`, `updated_by`, `created_at`, ...) gives 400 and the whole request is rejected before anything is written, so a patch can't move a row to another key or change its tokens or audit fields. No caller in this repository or in EE `bpmn-register` (its tests patch `data.*`) uses other paths. `previousValue` is only used to keep `search_string*` in step with a patched `data.*` value, and that still works.
- Before enabling `strict`, add the services that call destructive routes or manage row tokens to `trustedCallers`, and give other writers their tokens in `userAllowTokens`. `GET /records/search` filters rows by the caller tokens before count/paging, hides fields, and returns 403 `Search field is not readable.` when the searched field (or, without `search_key`, the derived `search_string`) is hidden or partly projected; `search.<keyId>.defaultSearchKey` supplies a safe data path when the caller omits `search_key`. Trusted callers keep the previous unrestricted behaviour.

## Stream export and import

`GET /registers/:id/stream-export?with_data=true` writes a register to a file, `POST /registers/stream-import` restores it: the register, its keys (functions, parent keys, access mode, encryption) and records (data, meta, access tokens, signature). IDs are kept and search strings are calculated by the key functions. Creation and update dates and authors are not restored, nor are the `person` and access info of the file (`meta.person` and `meta.historyMeta` of a record). A full round trip needs a caller in `auth.trustedCallers`: other callers get a reduced export.

The stream import can replace and delete data, so it is restricted:
- with `auth.strict: true` it needs a caller in `auth.trustedCallers`. Add the services that call it to `trustedCallers` before enabling `strict`;
- a user whose `auth.servicePermissions` entry has `keys` is always refused, with or without `strict`, because the file may write any key and the register itself.

The file is the register description as JSON, then each record as JSON, each after a separator, then an end mark with the number of records. The end mark of a reduced export also has `"reduced":true`, even when nothing was hidden. A file without records may hold the description alone. Send it as `multipart/form-data` or as a raw body; `application/json` is answered with 415. Files exported before the separators and the end mark were introduced (they contain `undefined`) are refused and must be exported again.

The whole file is checked before anything is saved; a damaged or self-contradicting file is answered with 400. Saving is not one transaction: if the service stops halfway, import the same file again.

The caller of the import is the author of what it writes. For every record it creates, updates or deletes, `person` and the access info of the history come from the `access-info` header, which is honoured only from `auth.trustedCallers`; without it they are empty.

The register and its keys show the caller of the import as their creator when it creates them. When it updates them, the stored creator stays and the caller is shown as the editor. Without a trusted `access-info` no new creator or editor is stored, and no editor is shown. `meta.createdByPerson` and `meta.updatedByPerson` of the file are not restored.

The answer lists what was `created`, `updated` and `deleted`. Keys and records that could not be saved or deleted are listed in `failed`, so check it even for status 200. With `clear_records=true`, records of the file's keys that are not in the file are deleted. Nothing is deleted when anything failed, the file has no records or it is a reduced export, and `clearRecordsSkipped` is then `true`. A reduced file still overwrites the records it holds, without the hidden fields.

The upload is limited by `server.maxBulkBodySize`, and a larger one is answered with 413. The same setting limits the JSON bodies of the authenticated bulk and import routes. It is 256 MB when not set. It takes a whole number of bytes (optionally with `b`) or a number with `kb`, `mb`, `gb`, `tb` or `pb`, in any letter case, of at least 1 byte, such as `256mb`. The service does not start with any other value. It is stored in `/tmp` during the import. Under Docker Compose `/tmp` is in memory and counts towards the 512 MB limit of the container, so a limit above 256 MB or several large imports at once need more memory or disk-based storage for `/tmp`.

## E2E infrastructure

`npm run test:e2e` (`jest.e2e.config.js`) runs `tests/**/*.e2e-spec.ts` against the real app, started through `src/bootstrap.ts` as in production, and enforces coverage of at least 80% statements and lines. Docker is required: Postgres and Redis are started through testcontainers. Postgres can instead be an external database when `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` are set. Upstream HTTP services (Elasticsearch, persist-link, Hyperledger Fabric) are replaced by local `node:http` stubs on ephemeral ports. Use `--runInBand --forceExit` for a stable run.

## Service dependencies

From the [C4 diagram](../../ARCHITECTURE.md#c4-container-diagram):

- `admin-api` → `register` (proxies)
- `task` → `register` (reads/writes records)
- `event` → `register` (uses)
- `register` → `sign-tool` (signs)
- `register` → PostgreSQL (`register` database)

`register` has no ingress and is never called directly by citizens or
businesses. Its record-management methods are exposed externally only
through `task`, which implements its own `/register/...` REST endpoints
(`components/task/src/controllers/register.ts`) that call out to this
service. Combined with `cabinet-api`'s wholesale proxy to `task`, external
access follows the chain `cabinet-api → task → register`. This indirection
exists so `task` can resolve and enforce user- and process-level access
permissions (per-unit allow-read/create/update/delete/history rules) before
a request reaches `register` — `register` has no visibility into the
requesting user or the BPMN workflow context on its own, so it relies on
`task` to attach that access decision to every call. See
[ARCHITECTURE.md § `admin-api` / `cabinet-api` as proxies to `task`](../../ARCHITECTURE.md#admin-api--cabinet-api-as-proxies-to-task).

## TLS to external services

Certificate verification is always on (the process no longer sets `NODE_TLS_REJECT_UNAUTHORIZED`). Defaults in `config-templates/register`
and the Helm chart point at in-cluster plain `http://` (sign tool); use `https://` for any external target.

For a private CA, either set `NODE_EXTRA_CA_CERTS=/path/to/ca.pem` for the process (all outgoing TLS), or set a per-target option
`tls = { "ca": "<PEM or path to PEM file>", "rejectUnauthorized": true }` in: `sign.json` (`tls`), the `plink` afterhandler config (`tls`),
the `elastic` afterhandler config (`options.tls`) and the blockchain provider params (`providerParams.tls`).
`rejectUnauthorized: false` is an explicit opt-out that is logged (`tls-verification-disabled`); do not use it in production.

Sign tool: `sign.json` also accepts `tls.cert` + `tls.key` (PEM or path) as a client certificate for mTLS. In production a plain `http://`
`sign.url` logs the warning `sign-plain-http`; set `sign.allowPlainHttp: true` to acknowledge it (NetworkPolicy/mesh-protected traffic).
