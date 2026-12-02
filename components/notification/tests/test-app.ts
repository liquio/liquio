// @ts-nocheck
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import supertest from 'supertest';
import * as pg from 'pg';
import nock from 'nock';
import createDebug from 'debug';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Config, Log, resetIdApiClient } from '@liquio/back-core';

import { buildAdapters } from '../src/bootstrap';
import { createConsoleLogProvider } from '../src/lib/console_log_provider';
import { setAppContext } from '../src/lib/context';

const debug = createDebug;

// Route raw console output through debug, so e2e runs stay quiet unless DEBUG=test:* is set.
for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
  console[method] = (...args) => debug('test:console')(...args);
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

// Point every still-eager `import { conf } from '../config/config'` (several controllers do this
// at module scope) at the tracked config-templates directory rather than the gitignored, optional
// `config/notification` directory a local dev checkout may or may not have populated.
process.env.CONFIG_PATH = path.join(__dirname, '../../../config-templates/notification');

// Jest force-sets NODE_ENV=test if nothing else set it, before any test file runs. config.ts
// resolves its env block as `process.env.NODE_ENV || mergedConfig.default_env`, so that forced
// "test" wins over "default_env": "production" in config-templates/notification/config.json,
// which has no "test" block - every eager `import { conf } from '../config/config'` would throw
// "Variable currentEnvConf.db is not defined." the moment it loads. Since that template only
// defines "production", resolve to it explicitly here rather than adding an unused "test" block.
if (process.env.NODE_ENV === 'test') {
  process.env.NODE_ENV = 'production';
}

const CONFIG_TEMPLATE_PATH = process.env.CONFIG_PATH;
const LIQUIO_CONFIG_PREFIX = process.env.LIQUIO_CONFIG_PREFIX || 'LIQUIO_CFG_NOTIFICATION';

// Obtain the default configuration object the same way src/config/config.ts does, without
// importing that module directly - it has its own CONFIG_PATH resolution and side effects we
// don't want to entangle this harness with.
const rawConfig: any = Config.load({
  configPath: CONFIG_TEMPLATE_PATH,
  secretPath: null,
  envPrefix: `${LIQUIO_CONFIG_PREFIX}_`,
  transform: (raw: any) => raw.config,
}).toObject();
const defaultEnv = rawConfig.default_env || 'production';
const versionsConfText = readFileSync(path.join(__dirname, '../src/config/versions.json.default'), 'utf8');
const versionsConf = JSON.parse(versionsConfText || '{}');
const defaultConf = { ...rawConfig[defaultEnv], ...versionsConf };

// The config template ships no admin password (NT-21), so the harness sets a test one.
export const TEST_ADMIN = { login: 'e2e-admin', password: 'e2e-admin-pass' };

const confOverride: any = { adminConfig: { ...TEST_ADMIN } };

// Credentials for the two auth middlewares (auth.ts's checkAuth/checkTestAuth), injected via
// config rather than seeded DB rows - checkAuth accepts a plain config.authorization.list match
// before ever falling back to the hashed Authorize table lookup.
export const TEST_AUTH = { user: 'e2e', password: 'e2e-pass' };
export const TEST_AUTH_HEADER = `Basic ${Buffer.from(`${TEST_AUTH.user}:${TEST_AUTH.password}`).toString('base64')}`;
export const TEST_SERVICE = {
  token: 'e2e-test-service-token',
  phones: ['+380501112233'],
  emails: ['e2e@example.com'],
  userIds: ['e2e-user-id'],
};

export class TestApp {
  static pgContainer;

  server: any;
  httpServer: any;
  port: number;
  log: any;

  constructor() {
    this.server = null;
    this.httpServer = null;
    this.log = null;
  }

  static async setup() {
    const app = new TestApp();
    await app.init();
    await app.listen();
    return app;
  }

  // Run this before all tests.
  static async beforeAll() {
    nock.restore();

    confOverride.authorization = { list: [TEST_AUTH] };
    confOverride.testService = TEST_SERVICE;

    const isExternalDb = !!process.env.DB_HOST;

    // Check if the database is already set up (i.e. CI).
    if (isExternalDb) {
      confOverride.db = {
        ...defaultConf.db,
        host: process.env.DB_HOST,
        username: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        port: parseInt(process.env.DB_PORT || '5432', 10),
        logging: debug('test:db'),
      };
    } else {
      // Start PostgreSQL container.
      this.pgContainer = await new PostgreSqlContainer('postgres:16').start();

      // Inject database credentials into the config.
      confOverride.db = {
        ...defaultConf.db,
        host: this.pgContainer.getHost(),
        username: this.pgContainer.getUsername(),
        password: this.pgContainer.getPassword(),
        database: this.pgContainer.getDatabase(),
        port: this.pgContainer.getMappedPort(5432),
        logging: debug('test:db'),
      };
    }

    await TestApp.applyMigrations(confOverride.db);

    nock.activate();
  }

  // Run migrations to set up the database schema.
  static async applyMigrations(dbConfig) {
    const url = `postgres://${dbConfig.username}:${dbConfig.password}@${dbConfig.host}:${dbConfig.port}`;

    const output = execSync(`npx sequelize db:migrate --url ${url}/${dbConfig.database} --migrations-path ./migrations`, {
      env: process.env,
    });
    debug('test:migration')(output.toString());

    // Confirm the connection is actually usable before handing it to the app.
    const client = new pg.Client({ connectionString: `${url}/${dbConfig.database}` });
    await client.connect();
    await client.end();
  }

  async init() {
    // Merge config with overrides, mirroring src/bootstrap.ts's `{conf, env}` shape.
    const conf = { ...defaultConf, ...confOverride };
    const config = { conf, env: defaultEnv };

    // Init log the same way src/index.ts does, before anything that might read the context log.
    const consoleLogProvider = createConsoleLogProvider(conf.log);
    const log = new Log([consoleLogProvider], ['console']);
    this.log = log;
    setAppContext({ log });

    // Deferred require: src/bootstrap.ts's start() sets the app context conf/env/adminStaticDir/extensions and
    // only then requires src/server.ts (and, transitively, every model's DB connection) - importing
    // it statically here would run that boot sequence before the context log/conf are ready.

    // Each app gets an id-api client built from its own config (start() inits it).
    resetIdApiClient();

    const start = require('../src/bootstrap').default;
    // Mirror src/index.ts's real adapter wiring: config's defaultMessenger ("testConsoleSmsAdapter")
    // routes through CustomGate to this adapter, which just logs and returns a canned response.
    this.server = start(config, undefined, buildAdapters(conf, log));
  }

  async listen() {
    // Port 0 lets the OS pick a free port atomically at listen time (no race between workers).
    await new Promise((resolve, reject) => {
      // express's app.listen() returns the underlying http.Server (not the app) - keep it
      // separately, since that's what actually needs closing in destroy().
      const httpServer = this.server.listen(0, '127.0.0.1');
      this.httpServer = httpServer;
      httpServer.once('error', reject);
      httpServer.once('listening', () => {
        httpServer.off('error', reject);
        resolve(undefined);
      });
    });
    this.port = this.httpServer.address().port;
  }

  // Run this before each test.
  static async beforeEach() {
    jest.clearAllMocks();
    nock.cleanAll();
  }

  // Run this after each test.
  static async afterEach() {
    if (nock.pendingMocks().length > 0) {
      throw new Error(`Nock not used: ${nock.pendingMocks().join(', ')}`);
    }
  }

  // Run this after all tests.
  static async afterAll() {
    nock.restore();
    await this.pgContainer?.stop();
  }

  // Register the hooks that boot the shared container and the app once for the spec file, and return the handle holding the app.
  static use(): { readonly app: TestApp } {
    const handle: { app: TestApp } = { app: undefined as any };
    beforeAll(async () => {
      await TestApp.beforeAll();
      handle.app = await TestApp.setup();
    });
    afterAll(async () => {
      await handle.app?.destroy();
      await TestApp.afterAll();
    });
    beforeEach(async () => {
      await TestApp.beforeEach();
    });
    afterEach(async () => {
      await TestApp.afterEach();
    });
    return handle;
  }

  // Obtain a client instance to interact with the application.
  request() {
    return supertest(`http://127.0.0.1:${this.port}`);
  }

  nock(...args: any[]) {
    return nock(...args);
  }

  // Destroy the application.
  async destroy() {
    if (this.httpServer) {
      await new Promise((resolve) => this.httpServer.close(resolve));
    }

    const { connection } = require('../src/models/DB');
    await connection?.close();
  }
}
