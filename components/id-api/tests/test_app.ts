import { execSync } from 'node:child_process';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import * as fs from 'node:fs';
import * as path from 'node:path';
import crypto from 'node:crypto';

import { GenericContainer, StartedTestContainer } from 'testcontainers';
import { RedisContainer, StartedRedisContainer } from '@testcontainers/redis';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import debug from 'debug';
import nock from 'nock';
import pg from 'pg';
import supertest from 'supertest';

import { Application } from '../src/application';
import { IdApiConfig } from '../src/config';
import { AuthMiddleware } from '../src/middleware';
import { Models } from '../src/models';
import { Services } from '../src/services';
import baseConfig from './base.config.json';

let logs: any[] = [];
jest.mock('@liquio/back-core', () => {
  const original = jest.requireActual('@liquio/back-core');
  const debugLog = debug('test:log');
  const debugReq = debug('test:request');
  const mockLog = jest.fn();
  const mockLogInstance = {
    save: jest.fn((type, data, level = 'info') => {
      logs.push({ type, data, level });
      if (process.env.DEBUG) {
        debugLog(`[${level}] ${type}`, data ?? '');
      }
    }),
    logRouter: jest.fn((req, res, next) => {
      debugReq(req.method, req.url);
      next();
    }),
    get: jest.fn(() => mockLog),
  };

  return {
    ...original,
    Log: {
      getInstance: jest.fn(() => mockLogInstance),
      save: jest.fn(),
      logRouter: jest.fn(),
    },
  };
});

export const config: IdApiConfig = baseConfig as IdApiConfig;
jest.mock('../src/config', () => {
  return {
    loadConfig: jest.fn(() => config),
  };
});

// Covers beforeAll hooks that boot testcontainers (slow on loaded CI runners), not just test bodies.
jest.setTimeout(120000);

export class TestApp extends Application {
  private static pgContainer: StartedPostgreSqlContainer;
  private static redisContainer: StartedRedisContainer;
  private static dexContainer: StartedTestContainer;
  private static dexConfigPath: string;
  public static dexUrl: string;
  private static httpServer?: http.Server;
  private static currentApp?: TestApp;

  constructor() {
    super(config);
  }

  static get logs() {
    return logs;
  }

  static clearLogs() {
    logs = [];
  }

  static async setup() {
    const app = new TestApp();
    await app.init();
    app.listen();
    return app;
  }

  // The port is held for the whole test file by a server bound to port 0 (assigned atomically by the OS),
  // so it is known before Dex starts and cannot be taken by another jest worker.
  private static async startHttpServer() {
    const server = http.createServer((req, res) => {
      const handler = this.currentApp?.expressHandler;
      if (!handler) {
        res.statusCode = 503;
        res.end();
        return;
      }
      handler(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, 'localhost', () => {
        server.off('error', reject);
        resolve();
      });
    });
    this.httpServer = server;
    config.port = (server.address() as AddressInfo).port;
  }

  private get expressHandler(): http.RequestListener {
    return this.express as unknown as http.RequestListener;
  }

  listen() {
    TestApp.currentApp = this;
    return TestApp.httpServer!;
  }

  static async beforeAll() {
    // Allow testcontainers to talk to docker
    nock.restore();

    await this.startHttpServer();

    // Check if the database is already set up (i.e. Gitlab CI)
    if (process.env.DB_HOST) {
      // Use the existing database connection
      config.db.host = process.env.DB_HOST;
      config.db.username = process.env.DB_USER!;
      config.db.password = process.env.DB_PASSWORD!;
      config.db.database = process.env.DB_NAME!;
      config.db.port = parseInt(process.env.DB_PORT || '5432', 10);
    } else {
      // Start PostgreSQL container
      this.pgContainer = await new PostgreSqlContainer('postgres:16').start();

      // Inject database credentials into the config
      config.db.username = this.pgContainer.getUsername();
      config.db.database = this.pgContainer.getDatabase();
      config.db.password = this.pgContainer.getPassword();
      config.db.port = this.pgContainer.getMappedPort(5432);
    }

    {
      const url = `postgres://${config.db.username}:${config.db.password}@${config.db.host}:${config.db.port}`;

      // Add needed extensions at the database level
      {
        const client = new pg.Client({ connectionString: `${url}/${config.db.database}` });
        await client.connect();
        await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA pg_catalog;');

        // Create a unique database for each test run
        if (process.env.DB_HOST) {
          const uniqueDbName = `test_db_${crypto.randomBytes(8).toString('hex')}`;
          await client.query(`CREATE DATABASE ${uniqueDbName};`);
          config.db.database = uniqueDbName;
        }
        await client.end();
      }

      // Install extenstions to the test database
      if (process.env.DB_HOST) {
        const client = new pg.Client({ connectionString: `${url}/${config.db.database}` });
        await client.connect();
        await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA pg_catalog;');
        await client.end();
      }

      // Run migrations to setup the database schema
      const output = execSync(`npx sequelize db:migrate --url ${url}/${config.db.database}`, { env: process.env });
      debug('test:migration')(output.toString());
    }

    if (process.env.REDIS_HOST) {
      // Use the existing Redis connection
      config.redis.host = process.env.REDIS_HOST;
      config.redis.port = parseInt(process.env.REDIS_PORT || '6379', 10);
    } else {
      // Start Redis container
      this.redisContainer = await new RedisContainer('redis:8').start();

      // Inject Redis credentials into the config
      config.redis.host = this.redisContainer.getHost();
      config.redis.port = this.redisContainer.getMappedPort(6379);
    }

    // Start Dex container for OIDC tests
    // Create a temporary dex.yaml with dynamic port values
    const dexTemplatePath = path.join(__dirname, 'dex.yaml');
    const dexTemplate = fs.readFileSync(dexTemplatePath, 'utf-8');

    // We'll use localhost and let testcontainers assign actual port later
    // For now, use port 5556 in config (Dex's internal port)
    // Then replace redirect URI with the actual app port
    const dexConfig = dexTemplate.replace(
      /redirectURIs:\s*\n\s*- 'http:\/\/localhost:\d+/g,
      `redirectURIs:\n      - 'http://localhost:${config.port}`,
    );

    // Write config to a temporary file
    const dexTempDir = path.join(__dirname, '..', '.dex-temp');
    if (!fs.existsSync(dexTempDir)) {
      fs.mkdirSync(dexTempDir, { recursive: true });
    }
    const dexConfigPath = path.join(dexTempDir, `dex-${Date.now()}.yaml`);
    fs.writeFileSync(dexConfigPath, dexConfig);

    this.dexConfigPath = dexConfigPath;

    // Start Dex container
    this.dexContainer = await new GenericContainer('dexidp/dex:v2.45.0')
      .withExposedPorts(5556)
      .withBindMounts([
        {
          source: dexConfigPath,
          target: '/etc/dex/config.yaml',
          mode: 'ro',
        },
      ])
      .withCommand(['dex', 'serve', '/etc/dex/config.yaml'])
      .withStartupTimeout(60000)
      .start();

    const dexHost = this.dexContainer.getHost();
    const dexMappedPort = this.dexContainer.getMappedPort(5556);
    this.dexUrl = `http://${dexHost}:${dexMappedPort}`;

    // Allow nock to let through requests to Dex for auth/token/userinfo
    nock.enableNetConnect((host) => host.includes(dexHost));

    // Activate nock to intercept HTTP requests
    nock.activate();
  }

  static async beforeEach() {
    jest.clearAllMocks();
    nock.cleanAll();

    // Setup HTTP request interception
    nock('http://sign-tool').get('/test/ping').reply(200, 'PONG');

    // Mock OIDC discovery endpoint with correct URLs (persistent for multiple calls)
    const dexHostname = new URL(this.dexUrl).hostname;
    const dexPort = new URL(this.dexUrl).port;
    nock(`http://${dexHostname}:${dexPort}`)
      .persist()
      .get('/.well-known/openid-configuration')
      .reply(200, {
        issuer: this.dexUrl,
        authorization_endpoint: `${this.dexUrl}/auth`,
        token_endpoint: `${this.dexUrl}/token`,
        userinfo_endpoint: `${this.dexUrl}/userinfo`,
        jwks_uri: `${this.dexUrl}/.well-known/jwks.json`,
      });
  }

  static async afterAll() {
    nock.restore();
    const httpServer = this.httpServer;
    this.httpServer = undefined;
    this.currentApp = undefined;
    if (httpServer) {
      httpServer.closeAllConnections();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    const results = await Promise.allSettled([this.pgContainer?.stop(), this.redisContainer?.stop(), this.dexContainer?.stop()]);

    // Clean up temporary Dex config file
    if (this.dexConfigPath && fs.existsSync(this.dexConfigPath)) {
      fs.unlinkSync(this.dexConfigPath);
    }

    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) throw failed.reason;
  }

  // Register the hooks that boot the shared containers and one app for the spec file, and return the handle holding the app.
  // `configure` runs after the containers are up and before the app is created (adjust `config` there).
  static use(options: { configure?: () => void | Promise<void> } = {}): { readonly app: TestApp } {
    const handle: { app: TestApp } = { app: undefined as unknown as TestApp };
    beforeAll(async () => {
      await TestApp.beforeAll();
      await TestApp.beforeEach();
      await options.configure?.();
      handle.app = await TestApp.setup();
    });
    afterAll(async () => {
      await handle.app?.destroy();
      await TestApp.afterAll();
    });
    return handle;
  }

  request() {
    const address = `http://localhost:${config.port}`;
    return supertest(address);
  }

  async destroy() {
    try {
      await this.stop();
    } finally {
      if (TestApp.currentApp === this) {
        TestApp.currentApp = undefined;
      }

      // Reset the singleton instances to ensure a clean state for each test
      delete (Models as any).singleton;
      delete (Services as any).singleton;
      delete (AuthMiddleware as any).singleton;
    }
  }
}
