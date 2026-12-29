import http from 'node:http';

import express, { type Request, type Response, type NextFunction, type Express } from 'express';
import bodyParser from 'body-parser';
import compression from 'compression';
import cors from 'cors';
import proxy from 'express-http-proxy';
import { AppInfo, asyncLocalStorageMiddleware, getTraceId } from '@liquio/back-core';

import { getConfig, getLog } from './lib/context';
import AppIdentHeaders from './lib/app_ident_headers';
import AuthController from './controllers/auth';
import TestController from './controllers/test';
import { compilePathMatcher, isSuspiciousPath } from './lib/custom_api_path_matcher';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './lib/invalid_json_body';
import { sanitizeProxyHeaders } from './lib/proxy_headers';
import { isMainProxyPathAllowed } from './lib/proxy_filter';
import { publicError } from './lib/public_error';
import { redactHeaders, redactUrl, safeError, urlPath } from './lib/redact';

// Constants.
const NULL_OBJECT_BASE64 = 'bnVsbA=='; // NULL-object string (`null`) as base64 equals `bnVsbA==`.
const USER_DATA_HEADER = 'User-Data';
const ALLOW_TOKENS_HEADER = 'Allow-Tokens';
const CLIENT_FORBIDDEN_HEADERS = [USER_DATA_HEADER, ALLOW_TOKENS_HEADER]; // Set by cabinet-api only, never taken from the client.
const MAX_HEADER_SIZE = 65535; // Raised from Node's 16 KiB default to fit large auth headers.

/**
 * Router.
 */
class Router {
  private static singleton: Router;

  /**
   * Route service constructor.
   */
  constructor() {
    // Singleton.
    if (!Router.singleton) {
      // Init singleton.
      Router.singleton = this;
    }

    // Return singleton.
    return Router.singleton;
  }

  /**
   * Init.
   */
  async init(): Promise<void> {
    // Init Express app.
    const app = express();

    app.use(asyncLocalStorageMiddleware);

    // Enable response compression support.
    app.use(compression());

    // Log requests.
    app.use(this.logRouter.bind(this));

    // Allow CORS.
    app.use(
      cors({
        origin: '*',
        methods: 'GET, POST, PUT, DELETE, OPTIONS',
        allowedHeaders: 'Origin, X-Requested-With, Content-Type, Accept, token, Authorization, debug-user-id, enabled-mocks',
        exposedHeaders: 'Name, Version, Customer, Environment, returned-mocks, external-reader-errors, new_token',
      }),
    );

    // Init routes.
    this.controllers = this.initRoutes(app);

    // Start listening.
    await this.listen(app);
  }

  private controllers: any;

  /**
   * Init routes.
   * @private
   * @param {object} app Express app.
   * @returns {object} Controllers.
   */
  initRoutes(app: Express): { ping: TestController; auth: AuthController } {
    // Init controllers.
    const authController = new AuthController();
    const testController = new TestController();
    const appInfo = new AppInfo();
    authController.initRoutes(app);

    // Test controller.
    app.get(
      '/test/ping',
      bodyParser.json({ limit: getConfig().server.maxBodySize }),
      AppIdentHeaders.middleware,
      testController.ping.bind(testController),
    );

    // Proxy to custom APIs.
    const { customApis = [] } = getConfig().discovery;
    for (const customApi of customApis) {
      // Define custom API params.
      const {
        apiName,
        proxyTo,
        authHeader,
        sendUserData = true, // Authenticated by default; set explicitly to false for public custom APIs.
        isCheckJwtOnly = false, // Check user JWT without sending user auth data (from ID) to custom API. Fresh JWT only (auth.jwtOnlyFreshnessSeconds, 15 min by default), otherwise full ID session check.
        headers,
        allowedUnits = [],
        allowedPaths = [],
      } = customApi;
      const route = `/custom/${apiName}`;
      const isAuthenticated = sendUserData || isCheckJwtOnly;

      // Fail closed per route: skip a custom API without an explicit allow-list, keep the app running.
      if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) {
        getLog().save('custom-api-invalid-config', { apiName, error: '"allowedPaths" allowlist is missing or empty' });
        continue;
      }

      // forwardClientToken + cabinet auth would re-leak the cabinet JWT (ID access/refresh tokens) as `token`.
      if (isAuthenticated && allowedPaths.some((allowedPath: { forwardClientToken?: boolean }) => allowedPath && allowedPath.forwardClientToken)) {
        getLog().save('custom-api-invalid-config', {
          apiName,
          error: '"forwardClientToken" cannot be combined with sendUserData/isCheckJwtOnly',
        });
        continue;
      }

      // Compile path matchers once per API.
      const compiledAllowedPaths = allowedPaths.map(
        (allowedPath: { method: string; path: string; authorizationHeader?: string; forwardClientToken?: boolean }) => ({
          ...allowedPath,
          matches: compilePathMatcher(allowedPath.path),
        }),
      );

      // Init proxy.
      app.use(
        route,
        (req: Request, _res: Response, next: NextFunction) => {
          getLog().save('proxy-to', { proxyTo, route });
          next();
        },
        isAuthenticated ? authController.getAuthMiddleware({ isCheckJwtOnly }) : (req: Request, _res: Response, next: NextFunction) => next(),
        authController.getCheckUserInOneOfUnits(allowedUnits),
        proxy(proxyTo, {
          // Define request decorator.
          proxyReqOptDecorator: function (proxyReqOpts: any, req: Request) {
            return new Promise(function (resolve, reject) {
              // Define params.
              const { method: reqMethod } = proxyReqOpts;
              const reqAuthorizationHeader = req.headers['authorization'];
              const reqPath = (req.url || '').split('?')[0];

              // Reject encoded separators/null bytes before any pattern matching.
              if (isSuspiciousPath(reqPath)) {
                return reject('Not allowed');
              }

              // Check allowed paths.
              const matchedPath = compiledAllowedPaths.find(
                ({ method, matches, authorizationHeader }) =>
                  reqMethod === method && matches(reqPath) && reqAuthorizationHeader === authorizationHeader,
              );
              if (!matchedPath) {
                return reject('Not allowed');
              }

              // Strip client credentials: the proxy forwards all incoming headers, including the cabinet JWT and cookies.
              // `forwardClientToken` opts a path out for non-authenticated APIs that use `token` for their own value.
              if (!matchedPath.forwardClientToken) {
                delete proxyReqOpts.headers['token'];
              }
              delete proxyReqOpts.headers['cookie'];
              delete proxyReqOpts.headers['authorization'];
              // Drop client-supplied User-Data/Allow-Tokens (any case) before configured headers are applied.
              sanitizeProxyHeaders(proxyReqOpts.headers, CLIENT_FORBIDDEN_HEADERS);

              // Re-apply the matched path's own authorization header, if any.
              if (matchedPath.authorizationHeader) {
                proxyReqOpts.headers['Authorization'] = matchedPath.authorizationHeader;
              }

              // Set header.
              if (headers) {
                for (const [key, value] of Object.entries(headers)) {
                  proxyReqOpts.headers[key] = value;
                }
              }

              // TODO Replace it by Set headers
              // Set auth header.
              if (authHeader) {
                proxyReqOpts.headers['Authorization'] = authHeader;
              }

              // Prevent manually setting User Data.
              proxyReqOpts.headers[USER_DATA_HEADER] = NULL_OBJECT_BASE64;

              // Set User Data.
              if (sendUserData && (req as any).authUserInfo && (req as any).authUserUnits) {
                const { userId, email, provider, phone, ipn, edrpou, firstName, lastName, middleName, companyName } = (req as any).authUserInfo;
                const userInfo = JSON.stringify({
                  userId,
                  email,
                  provider,
                  phone,
                  ipn,
                  edrpou,
                  firstName,
                  lastName,
                  middleName,
                  separatedAuthUserUnits: (req as any).separatedAuthUserUnits,
                  authUserUnits: (req as any).authUserUnits,
                  companyName,
                });
                proxyReqOpts.headers[USER_DATA_HEADER] = Buffer.from(userInfo, 'utf8').toString('base64');

                const allowTokens = []
                  .concat(...(req as any).authUserUnitEntities.all.map(({ allowTokens }: any) => allowTokens))
                  .filter(Boolean)
                  .filter((token: string, index: number, self: string[]) => self.indexOf(token) === index);

                proxyReqOpts.headers[ALLOW_TOKENS_HEADER] = Buffer.from(JSON.stringify(allowTokens), 'utf8').toString('base64');
              }

              proxyReqOpts.headers['x-trace-id'] = getTraceId();
              proxyReqOpts.headers['x-trace-service'] = appInfo.name;

              // Resolve decorated options.
              resolve(proxyReqOpts);
            });
          },
        }),
      );
    }

    // Proxy other requests to main proxy.
    if (getConfig().discovery.mainProxy) {
      const { mainProxyDenyPaths, mainProxyAllowPaths } = getConfig().discovery;
      const proxyFilterConfig = { mainProxyDenyPaths, mainProxyAllowPaths };
      app.use(
        proxy(getConfig().discovery.mainProxy, {
          limit: getConfig().server.maxBodySize,
          filter: async (req: Request) => {
            // Internal task routes (and, in allow-list mode, everything not listed) are not reachable from outside.
            if (!isMainProxyPathAllowed(req.method, req.path, proxyFilterConfig)) {
              getLog().save('proxy-denied', { route: urlPath(req.originalUrl), method: req.method });
              return false;
            }
            getLog().save('proxy-to', { route: urlPath(req.originalUrl), method: req.method });
            return true;
          },
          proxyReqOptDecorator: function (proxyReqOpts: any) {
            sanitizeProxyHeaders(proxyReqOpts.headers, CLIENT_FORBIDDEN_HEADERS);
            proxyReqOpts.headers['x-trace-id'] = getTraceId();
            proxyReqOpts.headers['x-trace-service'] = appInfo.name;
            return proxyReqOpts;
          },
          proxyErrorHandler: (err: Error, res: any, next: NextFunction) => {
            getLog().save(
              'proxy-error',
              { error: { message: err.message, stack: err.stack }, route: urlPath(res.req.originalUrl), method: res.req.method },
              'error',
            );
            res.status(500).json({ error: { message: 'Proxy error' } });
            next();
          },
        }),
      );

      // Requests rejected by the proxy filter end here.
      app.use((_req: Request, res: Response) => {
        res.status(404).json({ error: { message: 'Not found' } });
      });
    }

    // Handle errors.
    app.use(this.jsonErrorHandler.bind(this));

    return {
      ping: testController,
      auth: authController,
    };
  }

  /**
   * Listen.
   * @private
   * @param {object} app Express app.
   */
  private async listen(app: Express): Promise<void> {
    return new Promise((resolve) => {
      // Start server listening.
      const { hostname, port } = getConfig().server;
      http.createServer({ maxHeaderSize: MAX_HEADER_SIZE }, app).listen(port, hostname, () => {
        getLog().save('api-listening-started', { url: `http://${hostname}:${port}` });
        resolve();
      });
    });
  }

  /**
   * Log router.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   * @param {function} next Next handler.
   */
  private async logRouter(req: Request, res: Response, next: NextFunction): Promise<void> {
    // Define params.
    const method = req && req.method;
    const headers = redactHeaders(req && req.headers);
    const url = redactUrl(req && req.url);
    const remoteAddress = (req.connection as any).remoteAddress;
    const xForwardedFor = req.headers['x-forwarded-for'] || null;
    const userIp = { remoteAddress, xForwardedFor };
    const userAgent = req.headers['user-agent'] || null;

    // Save.
    getLog().save('http-request', { url, method, headers, userAgent, userIp });

    this.attachResponseLogger(req, res);

    // Go next.
    next();
  }

  private jsonErrorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
    // The parser error repeats the request body in `message`, `stack` and `body`, so none of it is logged or answered.
    if (isInvalidJsonBodyError(err)) {
      const traceId = getTraceId();
      getLog().save('proxy-error', { message: INVALID_JSON_BODY_MESSAGE, status: 400, traceId });
      res.status(400).json({ error: { message: INVALID_JSON_BODY_MESSAGE }, traceId });
      return;
    }

    getLog().save('proxy-error', { ...safeError(err), traceId: getTraceId() });

    let status = 500;

    // Handle HTTP errors.
    if ((err as any).status) {
      status = Number((err as any).status);
      if (!Number.isInteger(status) || status < 400 || status > 599) {
        status = 500;
      }

      // Handle proxy connection errors.
    } else if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes((err as any).code)) {
      status = 503;
    }

    // Client gets only a safe message (never raw error text, SQL or stack); details are in the log above.
    const message = status === 503 ? 'Service unavailable' : publicError(err, status);

    res.status(status);
    res.json({ error: { message }, traceId: getTraceId() });
  }

  /**
   * Attach logger to response handling.
   * @private
   * @param {object} res Express response object.
   */
  private attachResponseLogger(req: Request, res: Response): void {
    const time = Date.now();

    const originalSend = res.send;
    const originalEnd = res.end;
    const originalJson = res.json;
    let responseLogged = false;

    const logResponse = (body: any) => {
      if (!responseLogged) {
        getLog().save('http-response', {
          requestId: (req as any).requestId,
          method: req.method,
          url: redactUrl(req.url),
          statusCode: res.statusCode,
          responseSize: body ? body.length : 0,
          responseTime: Date.now() - time,
        });
        responseLogged = true;
      }
    };

    res.send = (body: any) => {
      logResponse(body);
      return originalSend.call(res, body);
    };

    res.end = (...args: any[]) => {
      logResponse(args[0]);
      return originalEnd.apply(res, args);
    };

    res.json = (body: any) => {
      logResponse(body);
      return originalJson.call(res, body);
    };
  }
}

export default Router;
