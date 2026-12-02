import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import supertest from 'supertest';
import pg from 'pg';
import nock from 'nock';
import debug from 'debug';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { RabbitMQContainer } from '@testcontainers/rabbitmq';
import { getContainerRuntimeClient, getReaper } from 'testcontainers';
import amqp from 'amqplib';
import jsonwebtoken from 'jsonwebtoken';
import { resetIdApiClient, resetRegisterApiClient } from '@liquio/back-core';

import { BpmnTaskCore } from '../src/bootstrap';
import { getConfig, getMessageBus } from '../src/lib/context';
import { prepareFixtures } from './fixtures';

const httpCommon = require('node:_http_common');

// E2E tests are slow, so we increase the timeout
// Covers beforeAll hooks that boot testcontainers (slow on loaded CI runners), not just test bodies.
jest.setTimeout(120000);

// Mock the log module
jest.mock('@liquio/back-core', () => {
  const debug = require('debug');
  const original = jest.requireActual('@liquio/back-core');
  const { Log: OriginalLog } = original;
  const logs = [];
  return {
    ...original,
    Log: class extends OriginalLog {
      save(...args) {
        debug('test:log')(...args);
        logs.push(args);
      }

      getLogs() {
        return logs;
      }
    },
  };
});

// Mock the configuration module
// The template ships a placeholder download_token secret that the app refuses, so tests use their own.
const configOverride: any = { download_token: { jwtSecret: 'e2e-download-token-secret-0123456789', lifetimeInSeconds: 3600 } };
jest.mock('../src/lib/config', () => {
  const { Config } = require('@liquio/back-core');
  const baseConfig = Config.load({ configPath: '../../config-templates/task', secretPath: null }).toObject();

  const getMerged = () => ({ ...baseConfig, ...configOverride });

  return {
    getConfig: jest.fn().mockImplementation(getMerged),
    loadConfig: jest.fn().mockImplementation(() => {
      return getMerged();
    }),
  };
});

// Obtain the default configuration object

const { getConfig: getTemplateConfig } = require('../src/lib/config');
const defaultConfig = getTemplateConfig();

// nock (through @mswjs/interceptors) parses mocked requests with its own HTTP parsers and only frees them, never
// closes them. A freed parser stays alive natively and keeps the async context of the Jest test that made the
// request, which pins this file's whole module graph (app included) for the rest of the worker's life. Track the
// parsers created while this file runs (Node's own HTTP modules captured the class at load, so only late readers
// like the interceptor get the subclass) and close them in afterAll.
const OriginalHTTPParser = httpCommon.HTTPParser;
const mockHttpParsers = new Set<any>();
httpCommon.HTTPParser = class extends OriginalHTTPParser {
  constructor(...args) {
    super(...args);
    mockHttpParsers.add(this);
  }
};

export class TestApp extends BpmnTaskCore {
  port: number;
  static pgContainer;
  static redisContainer;
  static rabbitmqContainer;

  testAmqpConnection: any;
  testAmqpChannel: any;
  stopped = false;

  static async setup() {
    // `init` creates the id-api client from this app's config, so drop the one of a previous app.
    resetIdApiClient();
    resetRegisterApiClient();
    const app = new TestApp();
    await app.init();
    await app.listen();
    // Port 0 lets the OS pick a free port atomically; remember the real one.
    const { port } = (app as any).routerService.server.address() as AddressInfo;
    app.port = port;
    getConfig().server.port = port;
    return app;
  }

  // Run this before all tests
  static async beforeAll() {
    // Allow testcontainers to talk to docker
    nock.restore();

    configOverride.server = {
      ...defaultConfig.server,
      host: '127.0.0.1',
      hostname: '127.0.0.1',
      port: 0,
    };

    configOverride.auth = {
      ...defaultConfig.auth,
      LiquioId: {
        ...defaultConfig.auth.LiquioId,
        server: 'http://id.local',
        port: 80,
      },
    };

    configOverride.prometheus = {
      isDisabled: true,
    };

    const isExternalDb = !!process.env.DB_HOST;

    // Check if the database is already set up (i.e. Gitlab CI)
    if (isExternalDb) {
      configOverride.db = {
        ...defaultConfig.db,
        host: process.env.DB_HOST,
        username: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        port: parseInt(process.env.DB_PORT || '5432', 10),
        logging: debug('test:db'),
      };
    } else {
      // Start PostgreSQL container
      this.pgContainer = await new PostgreSqlContainer('postgres:16').start();

      // Inject database credentials into the config
      configOverride.db = {
        ...defaultConfig.db,
        host: this.pgContainer.getHost(),
        username: this.pgContainer.getUsername(),
        password: this.pgContainer.getPassword(),
        database: this.pgContainer.getDatabase(),
        port: this.pgContainer.getMappedPort(5432),
        logging: debug('test:db'),
      };
    }

    await TestApp.applyMigrations(isExternalDb, configOverride.db);

    if (process.env.REDIS_HOST) {
      // Use the existing Redis connection
      configOverride.redis = {
        ...defaultConfig.redis,
        host: process.env.REDIS_HOST,
        port: parseInt(process.env.REDIS_PORT || '6379', 10),
      };
    } else {
      // Start Redis container
      this.redisContainer = await new RedisContainer('redis:8').start();

      // Inject Redis credentials into the config
      configOverride.redis = {
        ...defaultConfig.redis,
        host: this.redisContainer.getHost(),
        port: this.redisContainer.getMappedPort(6379),
      };
    }

    // Start RabbitMQ container.
    this.rabbitmqContainer = await new RabbitMQContainer('rabbitmq:3-management').start();
    configOverride.message_queue = {
      ...defaultConfig.message_queue,
      amqpConnection: this.rabbitmqContainer.getAmqpUrl(),
      readingQueueName: 'bpmn-task-incoming',
      writingQueueName: 'bpmn-manager-incoming',
      enabledReadingGeneratingPdfMessages: true,
      delayedAutoCommitQueues: { '1s': 1 },
      retryConnectionTime: 60 * 60 * 1000,
    };

    configOverride.iit = {
      useExternal: true,
      externalApi: 'http://sign-tool',
    };

    // Activate nock to intercept HTTP requests
    nock.activate();

    // Setup HTTP request interception
    // nock('http://sign-tool').get('/test/ping').reply(200, 'PONG');
  }

  static async applyMigrations(isExternalDb, dbConfig) {
    const url = `postgres://${dbConfig.username}:${dbConfig.password}@${dbConfig.host}:${dbConfig.port}`;

    // Add needed extensions at the database level
    const client = new pg.Client({
      connectionString: `${url}/${dbConfig.database}`,
    });
    await client.connect();
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA pg_catalog;');

    // Create a unique database for each test run
    if (isExternalDb) {
      const uniqueDbName = `test_db_${randomBytes(8).toString('hex')}`;
      await client.query(`CREATE DATABASE ${uniqueDbName};`);
      dbConfig.database = uniqueDbName;
    }
    await client.end();

    // Install extenstions to the test database
    if (isExternalDb) {
      const client = new pg.Client({
        connectionString: `${url}/${dbConfig.database}`,
      });
      await client.connect();
      await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA pg_catalog;');
      await client.end();
    }

    // Run migrations to setup the database schema
    const output = execSync(`npx sequelize db:migrate --url ${url}/${dbConfig.database} --migrations-path ../manager/migrations`, {
      env: process.env,
    });
    debug('test:migration')(output.toString());

    // Run seeders to setup the database data
    {
      const client = new pg.Client({
        connectionString: `${url}/${dbConfig.database}`,
      });
      await client.connect();
      try {
        const testData = readFileSync('../manager/data/test.e2e.sql', 'utf8');
        debug('test:db')(
          await client
            .query(testData)
            .then((res: any) => `Executed ${res.length} queries`)
            .catch((err) => `Failed to seed data: ${err}`),
        );
      } catch (error) {
        const wrapped: any = new Error(`Unable to load test data: ${error.message}`);
        wrapped.cause = error;
        throw wrapped;
      }
      await client.end();
    }
  }

  // Register the hooks that boot the shared containers and the app once for the spec file, and return the handle holding the app.
  static use(options: { fixtures?: boolean } = {}): { readonly app: TestApp } {
    const handle: { app: TestApp } = { app: undefined as any };

    beforeAll(async () => {
      await TestApp.beforeAll();
      handle.app = await TestApp.setup();
      if (options.fixtures !== false) {
        await prepareFixtures(handle.app);
      }
    });

    afterAll(async () => {
      // A test may stop the app itself (and tidy up after it), so only destroy a running one.
      if (!handle.app?.stopped) await handle.app?.destroy();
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

  // Run this after each test
  static async afterEach() {
    // Fail if not all nocks were used
    if (nock.pendingMocks().length > 0) {
      throw new Error(`Nock not used: ${nock.pendingMocks().join(', ')}`);
    }
  }

  // Run this after each test
  static async beforeEach() {
    jest.clearAllMocks();
  }

  // Run this after all tests
  static async afterAll() {
    nock.restore();
    const started = [this.pgContainer, this.redisContainer, this.rabbitmqContainer].some(Boolean);
    await Promise.all([this.pgContainer?.stop(), this.redisContainer?.stop(), this.rabbitmqContainer?.stop()]);
    if (started) await TestApp.closeReaperConnection();
    httpCommon.HTTPParser = OriginalHTTPParser;
    for (const parser of mockHttpParsers) parser.close();
    mockHttpParsers.clear();
  }

  // Each test file loads its own testcontainers copy, which opens its own unref'd socket to the shared Ryuk
  // container and never closes it. Opened inside a Jest hook, that socket keeps the hook's async context, so
  // it pins this file's whole module graph (app included) for the rest of the worker's life. Workers then grow
  // to several GB and exit too slowly for Jest ("A worker process has failed to exit gracefully").
  // Our containers are already stopped, and Ryuk keeps running for the other connections and the next file.
  static async closeReaperConnection() {
    const reaper: any = await getReaper(await getContainerRuntimeClient());
    reaper.socket?.destroy();
  }

  // Obtain a client instance to interact with the application
  request() {
    const address = `http://127.0.0.1:${this.port}`;
    return supertest(address);
  }

  // Generate a JWT token for a user
  generateUserToken(userId) {
    const payload = {
      userId,
      authTokens: {
        accessToken: randomBytes(32).toString('hex'),
        refreshToken: randomBytes(32).toString('hex'),
      },
    };
    return {
      jwt: jsonwebtoken.sign(JSON.stringify(payload), getConfig().auth.jwtSecret),
      payload,
    };
  }

  nock(...args) {
    return args.length === 0 ? nock : (nock as any)(...args);
  }

  /**
   * Getter that creates and returns a nock instance configured for the LiquioId auth server.
   *
   * @returns {import('nock').Scope}
   */
  get nockId() {
    const { server, port } = getConfig().auth.LiquioId;
    return nock(`${server}:${port}`);
  }

  model(modelName) {
    const model = this.models?.models?.[modelName]?.model;
    if (!model) {
      throw new Error(`Model ${modelName} not found`);
    }
    return model;
  }

  // Get (or open) the single AMQP channel reused by the test helpers below.
  async getTestAmqpChannel() {
    if (!this.testAmqpConnection) {
      this.testAmqpConnection = await amqp.connect(getConfig().message_queue.amqpConnection);
    }
    if (!this.testAmqpChannel) {
      this.testAmqpChannel = await this.testAmqpConnection.createChannel();
    }
    return this.testAmqpChannel;
  }

  // Publish a message to a queue of the app through the test channel.
  async publishMessage(queueName: string, message: object) {
    const channel = await this.getTestAmqpChannel();
    await channel.assertQueue(queueName, { durable: true });
    channel.sendToQueue(queueName, Buffer.from(JSON.stringify(message)), { persistent: true });
  }

  // Wait until the check returns a truthy value (no fixed sleeps).
  async waitFor<T>(check: () => Promise<T> | T, timeoutMs = 20000, intervalMs = 200): Promise<T> {
    const started = Date.now();
    for (;;) {
      const result = await check();
      if (result) return result;
      if (Date.now() - started > timeoutMs) throw new Error('waitFor: timeout');
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  async stop(...args: Parameters<BpmnTaskCore['stop']>) {
    this.stopped = true;
    return super.stop(...args);
  }

  // Destroy the application
  async destroy() {
    await this.testAmqpChannel?.close().catch(() => undefined);
    await this.testAmqpConnection?.close().catch(() => undefined);
    const bus = getMessageBus();
    if (bus) {
      await bus.close();
    }
    // Drop keep-alive sockets so close() can't hang, then stop (awaits server close).
    (this as any).routerService?.server?.closeAllConnections?.();
    await this.stop();
    // The sandbox isolate is never disposed by stop() and keeps native handles to host functions of this test
    // file, which pins its whole module graph for the rest of the worker's life. A later app in the same file
    // gets a new isolate (the engine recreates a disposed one).
    (this.sandbox as any)?.isolatedEngine?.isolate?.dispose();
  }
}
