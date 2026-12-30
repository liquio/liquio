import express from 'express';
import cors from 'cors';
import { asyncLocalStorageMiddleware, getTraceId } from '@liquio/back-core';

import { AppIdentHeaders } from '../../lib/app_ident_headers';
import { HttpRequest } from '../../lib/http_request';
import { Controllers } from '../../controllers';
import { Validators } from '../../validators';
import { routes } from './routes';
import typeOf from '../../lib/type_of';
import { errorHandler } from './error_handler';
import { GENERIC_SERVER_ERROR } from '../../lib/public_error';
import { getLog } from '../../lib/context';

/**
 * Router service.
 */
export class RouterService {
  private static singleton: RouterService;
  config: any;
  controllers: any;
  express: any;
  server: any;
  validators: any;

  /**
   * Route service constructor.
   * @param {object} config Config object.
   */
  constructor(config) {
    // Define singleton.
    if (!RouterService.singleton) {
      this.config = config;
      this.controllers = {};
      this.validators = {};
      this.server = null;
      RouterService.singleton = this;
    }

    // Return singleton.
    return RouterService.singleton;
  }

  /**
   * Controllers classes list.
   */
  static get ControllersList() {
    return Controllers.List;
  }

  /**
   * Init.
   * @param {object} [options]
   * @param {object} [options.customValidators] Custom validators as { someValidatorName: SomeValidatorClass, anotherValidatorName: AnotherValidatorClass }.
   * @param {object} [options.customRoutes] Custom routes as { 'GET /some_url': { middlewares: [{ name: 'someMiddleware', method: 'someMiddlewareMethod' }], controller: { name: 'someController', method: 'someControllerMethod' } } }.
   */
  async init(options: any = {}) {
    // Define params.
    const { customValidators, customRoutes } = options;

    // Init Express app.
    const app = express();

    // Use extended query parser.
    app.set('query parser', 'extended');

    // Trust proxy: hop count, or IP/CIDR/preset list of known proxies. Unset trusts nothing, so `req.ip` is the socket address.
    // Behind ingress and cabinet-api (which forwards the ingress-set `X-Forwarded-For` untouched) use `1`.
    const { trustProxy } = this.config.server || {};
    if (trustProxy !== undefined) {
      app.set('trust proxy', trustProxy);
    }

    // Tracing.
    app.use(asyncLocalStorageMiddleware);

    // Save request info to log.
    app.use(getLog().logRouter.bind(getLog()));

    // App info in headers.
    AppIdentHeaders.add(app);

    // Allow CORS.
    app.use(
      cors({
        origin: '*',
        methods: 'GET, POST, PUT, DELETE, OPTIONS',
        allowedHeaders: 'Origin, X-Requested-With, Content-Type, Accept, token, Authorization, debug-user-id, enabled-mocks',
        exposedHeaders: 'Name, Version, Customer, Environment, returned-mocks, external-reader-errors',
      }),
    );

    // Init routes.
    this.initRoutes(app, customValidators, customRoutes);

    this.express = app;
  }

  /**
   * Init routes.
   * @private
   * @param {object} app Express app.
   * @param {object} [customValidators] Custom validators as { someValidatorName: SomeValidatorClass, anotherValidatorName: AnotherValidatorClass }.
   * @param {object} [customRoutes] Custom routes as { 'GET /some_url': { middlewares: [{ name: 'someMiddleware', method: 'someMiddlewareMethod' }], controller: { name: 'someController', method: 'someControllerMethod' } } }.
   */
  initRoutes(app, customValidators: any = {}, customRoutes: any = {}) {
    // Define JSON body parser.
    const maxBodySize = this.config.server.maxBodySize;
    const rawBody = HttpRequest.getRawBody(maxBodySize);
    const jsonBodyParser = HttpRequest.getJsonBodyParser(maxBodySize);
    const urlencodedBodyParser = HttpRequest.getUrlencodedBodyParser();
    const formDataBodyParser = HttpRequest.getFormDataBodyParser();
    const formDataBodyParserInMemory = HttpRequest.getFormDataBodyParserInMemory();
    const xmlBodyParser = HttpRequest.getXmlBodyParser();

    // Init controllers.
    this.controllers = new Controllers(this.config);
    this.validators = new Validators(this.config, customValidators);

    // Define all routes.
    const allRoutes = {
      ...routes,
      ...customRoutes,
    };

    // Handle all routes.
    for (const routeKey in allRoutes) {
      // Define params.
      const [requestMethod, requestUrl] = routeKey.split(' ');
      const routeDescription = allRoutes[routeKey];
      const disableBodyParserDescription = !!routeDescription.disableBodyParser;
      const rawBodyDescription = !!routeDescription.rawBody;
      const urlencodedBodyParserDescription = !!routeDescription.urlencodedBodyParser;
      const formDataBodyParserDescription = !!routeDescription.formDataBodyParser;
      const formDataBodyParserInMemoryDescription = !!routeDescription.formDataBodyParserInMemory;
      const jsonBodyParserDescription = !!routeDescription.jsonBodyParser;
      const xmlBodyParserDescription = !!routeDescription.xmlBodyParser;
      const validatorDescription = routeDescription.validator;
      const middlewaresDescription = routeDescription.middlewares;
      const controllerDescription = routeDescription.controller;
      const authDescription = routeDescription.auth;
      const groupDescription = routeDescription.groups;
      const basicAuthDescription = routeDescription.basicAuth;
      const protectedBasicAuth = routeDescription.protectedBasicAuth;
      const basicOrBearerAuthDescription = routeDescription.bearerAuth;
      const externalIdHeaderAuthName = routeDescription.externalIdHeaderAuth;

      // Init all handlers.
      const auth = authDescription ? this.controllers.auth.getCheckMiddleware(authDescription, groupDescription) : (res, req, next) => next();

      let predefineRouteBodyParser;
      switch (true) {
        case disableBodyParserDescription:
          predefineRouteBodyParser = (res, req, next) => next();
          break;
        case rawBodyDescription:
          predefineRouteBodyParser = rawBody;
          break;
        case urlencodedBodyParserDescription:
          predefineRouteBodyParser = urlencodedBodyParser;
          break;
        case formDataBodyParserDescription:
          predefineRouteBodyParser = formDataBodyParser;
          break;
        case formDataBodyParserInMemoryDescription:
          predefineRouteBodyParser = formDataBodyParserInMemory(routeDescription.formDataBodyParserInMemory);
          break;
        case jsonBodyParserDescription:
          predefineRouteBodyParser = jsonBodyParser;
          break;
        case xmlBodyParserDescription:
          predefineRouteBodyParser = xmlBodyParser;
          break;
        default:
          predefineRouteBodyParser = jsonBodyParser;
      }
      const routeBodyParser = predefineRouteBodyParser;

      const catchAsync = (fn) => {
        return (req, res, next) => {
          if (typeof fn !== 'function') {
            getLog().save('router-controller-not-defined', { message: 'Controller for route not defined. Check router configuration.' }, 'error');
            return res.status(500).send({
              error: {
                message: GENERIC_SERVER_ERROR,
                code: 500,
              },
              traceId: getTraceId(),
            });
          }
          fn(req, res, next).catch(next);
        };
      };
      const basicOrBearerAuth = routeDescription.basicAuthOnly
        ? this.controllers.auth.basicOnlyAuth.bind(this.controllers.auth)
        : basicAuthDescription || basicOrBearerAuthDescription
          ? this.controllers.auth.basicOrBearerAuth.bind(this.controllers.auth)
          : (res, req, next) => next();

      const checkProtectedBasicAuth =
        basicAuthDescription && protectedBasicAuth
          ? this.controllers.auth.checkProtectedBasicAuth.bind(this.controllers.auth)
          : basicAuthDescription
            ? // No-op unless `basic_auth.scopedRoutes` is enabled.
              (req, res, next) => this.controllers.auth.checkScopedBasicAuth(req, res, next, routeDescription.allowBasicAuthWithoutRule)
            : (res, req, next) => next();

      const externalIdHeaderAuth =
        typeOf(externalIdHeaderAuthName) === 'string'
          ? this.controllers.auth.externalIdHeaderAuth.bind(this.controllers.auth)
          : () => (res, req, next) => next();

      const middlewares = middlewaresDescription.map((v) => this.controllers.getHandler(v.name, v.method));
      const controller = this.controllers.getHandler(controllerDescription.name, controllerDescription.method, controllerDescription.methodHandler);
      const validator =
        (validatorDescription && this.validators.getHandler(validatorDescription.name, validatorDescription.method)) || ((res, req, next) => next());

      const handlers = [
        externalIdHeaderAuth(externalIdHeaderAuthName), // !!Check External ID from HTTP Header before body parsing. Due to possible DDOS via large files (we need to temporary store them in memory for EDS checking).
        routeBodyParser,
        asyncLocalStorageMiddleware,
        basicOrBearerAuth,
        checkProtectedBasicAuth,
        auth,
        validator,
        this.validators.getValidationResultHandler(),
        ...middlewares,
        catchAsync(controller),
      ];

      // Define route.
      app[requestMethod.toLowerCase()](requestUrl, ...handlers);
    }

    app.all(/.*/, (_req, res, _next) => {
      res.status(404).send({
        error: {
          message: 'Page not found.',
          code: 404,
        },
      });
    });

    // Error handler middleware.
    app.use(errorHandler);
  }

  /**
   * Listen.
   * @private
   * @param {object} app Express app.
   */
  async listen() {
    return new Promise<void>((resolve, reject) => {
      // Start server listening.
      const hostname = this.config.server.hostname;
      const port = this.config.server.port;
      this.server = this.express.listen(port, hostname, (error?: Error) => {
        // Express 5 passes listen errors (e.g. EADDRINUSE) to the callback instead of throwing.
        if (error) {
          return reject(error);
        }
        getLog().save('server-listening-started', { url: `http://${hostname}:${port}` });
        resolve();
      });
    });
  }

  async stop() {
    return new Promise<void>((resolve) => {
      if (this.server) {
        this.server.close(() => {
          getLog().save('server-listening-stopped');
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}

// Export.
