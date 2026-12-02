// @ts-nocheck
import { execSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import supertest from 'supertest';
import nock from 'nock';
import * as pg from 'pg';
import createDebug from 'debug';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Config, Log, ConsoleLogProvider } from '@liquio/back-core';

import { bootstrap } from '../src/bootstrap';
import { setAppContext, getDb } from '../src/lib/context';

const debug = createDebug;

/** Runs fn with nock's http interception off, so testcontainers can reach the Docker socket; restores the previous state. */
async function withoutNock<T>(fn: () => Promise<T>): Promise<T> {
  const wasActive = nock.isActive();
  if (wasActive) nock.restore();
  try {
    return await fn();
  } finally {
    if (wasActive) nock.activate();
  }
}

// E2E tests are slow, so we increase the timeout.
// Covers beforeAll hooks that boot testcontainers (slow on loaded CI runners), not just test bodies.
jest.setTimeout(120000);

// Mock the log module, so tests don't spam the console and can hook into specific saved entries.
jest.mock('@liquio/back-core', () => {
  const original = jest.requireActual('@liquio/back-core');
  const { Log: OriginalLog } = original;
  const logs = [];
  const emitter = new EventEmitter();

  class MockLog extends OriginalLog {
    save(...args) {
      debug('test:log')(...args);
      logs.push(args);
      emitter.emit(args[0], args);
      return Promise.resolve();
    }

    getLogs() {
      return logs;
    }

    // Resolve as soon as a log entry of the given type is saved (or immediately, if one already was).
    waitForLog(type, timeoutMs = 5000) {
      const existing = logs.find(([entryType]) => entryType === type);
      if (existing) return Promise.resolve(existing);

      return new Promise((resolve, reject) => {
        const onLog = (args) => {
          clearTimeout(timeout);
          resolve(args);
        };
        const timeout = setTimeout(() => {
          emitter.off(type, onLog);
          reject(new Error(`Timed out waiting for a "${type}" log entry.`));
        }, timeoutMs);

        emitter.once(type, onLog);
      });
    }
  }

  return { ...original, Log: MockLog };
});

const CONFIG_PATH = process.env.CONFIG_PATH || join(__dirname, '../../../config-templates/filestorage');
const LIQUIO_CONFIG_PREFIX = process.env.LIQUIO_CONFIG_PREFIX || 'LIQUIO_CFG_FILESTORAGE';
const ENV_PREFIX = `${LIQUIO_CONFIG_PREFIX}_`;

// Auth token generated per test run: config templates ship no usable tokens.
export const TEST_AUTH_HEADER = `Basic ${Buffer.from(`e2e:${randomBytes(24).toString('hex')}`).toString('base64')}`;

export class TestApp {
  static pgContainer;

  config: any;
  log: any;
  providers: any;
  models: any;
  routerService: any;

  constructor() {
    this.config = null;
    this.log = null;
    this.providers = null;
    this.models = null;
    this.routerService = null;
  }

  static async setup() {
    const app = new TestApp();
    await app.init();
    await app.listen();
    return app;
  }

  // Run this before all tests. Overrides are pushed through env vars (the config loader's env override
  // mechanism), so both our own config object below and
  // src/lib/config.ts's separate module-level singleton (used by Preview's no-arg constructor)
  // resolve to the exact same values.
  static async beforeAll({ providers, preview }: { providers?: any; preview?: any } = {}) {
    // Read the base template once, only to compute full override objects to push back as env vars.
    const templateConfig = Config.load({ configPath: CONFIG_PATH, secretPath: null, envPrefix: ENV_PREFIX }).toObject();

    process.env.CONFIG_PATH = CONFIG_PATH;
    process.env.LIQUIO_CONFIG_PREFIX = LIQUIO_CONFIG_PREFIX;

    process.env[`${ENV_PREFIX}server`] = JSON.stringify({
      ...templateConfig.server,
      hostname: '127.0.0.1',
      maxUploadSize: 65536,
      // Port 0: the OS assigns a free port atomically at listen time (see listen()).
      port: 0,
    });

    // Templates ship an empty token list, so inject the generated test token.
    process.env[`${ENV_PREFIX}auth`] = JSON.stringify({
      ...templateConfig.auth,
      tokens: [TEST_AUTH_HEADER],
    });

    // No external file storage provider is exercised by the controllers under test.
    process.env[`${ENV_PREFIX}providers`] = JSON.stringify({
      ...templateConfig.providers,
      activeProvider: null,
      ...providers,
    });

    // Point the preview service at a closed local port, so tests exercise its
    // error-handling path deterministically instead of depending on real network access.
    process.env[`${ENV_PREFIX}preview`] = JSON.stringify({
      ...templateConfig.preview,
      server: 'http://127.0.0.1:1',
      timeout: 1000,
      ...preview,
    });

    const isExternalDb = !!process.env.DB_HOST;
    let dbConfig;

    // Check if the database is already set up (i.e. CI).
    if (isExternalDb) {
      dbConfig = {
        ...templateConfig.db,
        host: process.env.DB_HOST,
        username: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        port: parseInt(process.env.DB_PORT || '5432', 10),
        logging: false,
      };
    } else {
      // Start PostgreSQL container.
      this.pgContainer = await withoutNock(() => TestApp.startPostgres());

      // Inject database credentials into the config.
      dbConfig = {
        ...templateConfig.db,
        host: this.pgContainer.getHost(),
        username: this.pgContainer.getUsername(),
        password: this.pgContainer.getPassword(),
        database: this.pgContainer.getDatabase(),
        port: this.pgContainer.getMappedPort(5432),
        logging: false,
      };
    }

    process.env[`${ENV_PREFIX}db`] = JSON.stringify(dbConfig);

    await TestApp.applyMigrations(dbConfig);
  }

  // "write EPIPE" came from nock intercepting the Docker socket (now bypassed via withoutNock); the retry is a backstop.
  static async startPostgres(attempts = 3) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await new PostgreSqlContainer('postgres:16').start();
      } catch (error) {
        if (attempt >= attempts) {
          throw error;
        }
      }
    }
  }

  // Run migrations and seed a default container to set up the database schema and data.
  static async applyMigrations(dbConfig) {
    const url = `postgres://${dbConfig.username}:${dbConfig.password}@${dbConfig.host}:${dbConfig.port}`;

    const output = execSync(`npx sequelize db:migrate --url ${url}/${dbConfig.database} --migrations-path ./migrations`, {
      env: process.env,
    });
    debug('test:migration')(output.toString());

    // Seed the default container (id=1), mirroring src/seeders/201903041636-default-container.js.
    const client = new pg.Client({ connectionString: `${url}/${dbConfig.database}` });
    await client.connect();
    try {
      await client.query(
        `INSERT INTO containers (id, name, description, meta, created_by, updated_by, created_at, updated_at)
         VALUES (1, 'default', 'Default container', '{}', 'system', 'system', NOW(), NOW())
         ON CONFLICT (id) DO NOTHING`,
      );
      // Advance the id sequence past the manually-inserted row, so subsequent auto-increments don't collide with it.
      await client.query("SELECT setval(pg_get_serial_sequence('containers', 'id'), (SELECT MAX(id) FROM containers))");
    } finally {
      await client.end();
    }
  }

  async init() {
    // Load config the same way src/index.ts does, so it resolves to the exact env-var-overridden
    // values set in beforeAll() above — including for classes (e.g. Preview) that re-derive
    // config from this same module-level singleton instead of receiving it via constructor args.
    const { initialize: initializeConfig } = await import('../src/lib/config');
    const config = initializeConfig();
    this.config = config;

    // Init log.
    const consoleLogProvider = new ConsoleLogProvider('console', { excludeParams: config.log.excludeParams });
    const log = new Log([consoleLogProvider], ['console']);
    this.log = log;
    setAppContext({ log });

    // Same startup sequence as src/index.ts (validation, DB, providers, models, router).
    const { providers, models, router } = await bootstrap(config, log);
    this.providers = providers;
    this.models = models;
    this.routerService = router;
  }

  async listen() {
    // The router is already listening after bootstrap(); publish the OS-assigned port, so request() targets the real server.
    const address = this.routerService.httpServer.address();
    this.config.server.port = address.port;
  }

  // Run this before each test.
  static async beforeEach() {
    jest.clearAllMocks();
  }

  // Run this after all tests.
  static async afterAll() {
    await withoutNock(async () => {
      await this.pgContainer?.stop();
    });

    // nock activates on import and patches the shared http module; leave it off so it can't leak into the next file in this worker.
    nock.restore();
  }

  // Register the hooks that boot the shared container and the app once for the spec file, and return the handle holding the app.
  static use(options: { providers?: any; preview?: any } = {}): { readonly app: TestApp } {
    const handle: { app: TestApp } = { app: undefined as any };
    beforeAll(async () => {
      await TestApp.beforeAll(options);
      handle.app = await TestApp.setup();
    });
    afterAll(async () => {
      await handle.app?.destroy();
      await TestApp.afterAll();
    });
    beforeEach(async () => {
      await TestApp.beforeEach();
    });
    return handle;
  }

  // Obtain a client instance to interact with the application.
  request() {
    const address = `http://${this.config.server.hostname}:${this.config.server.port}`;
    return supertest(address);
  }

  // Destroy the application.
  async destroy() {
    if (getDb()) {
      await getDb().close();
    }
    const server = this.routerService?.httpServer;
    if (server?.listening) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    }
  }
}
