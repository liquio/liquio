// Import.
import express from 'express';
import { asyncLocalStorageMiddleware } from '@liquio/back-core';

import { getLog } from './lib/context';
import { redactUrl } from './lib/log_redact';
import AppIdentHeaders from './lib/app_ident_headers';
import Controllers from './controllers';
import Cors from './lib/cors';
import { errorHandler } from './lib/error_handler';
import HttpRequest from './lib/http_request';
import { Validators } from './validators';

/**
 * Router.
 */
class Router {
  /**
   * Route service constructor.
   * @param {object} config Config object.
   */
  constructor(config) {
    // Define singleton.
    if (!Router.singleton) {
      this.config = config;
      this.controllers = {};
      Router.singleton = this;
    }

    // Return singleton.
    return Router.singleton;
  }

  /**
   * Init.
   */
  async init() {
    // Init Express app.
    const app = express();
    const logger = getLog();

    app.use(asyncLocalStorageMiddleware);

    // Save request info to log.
    // Link hashes are bearer secrets, so the logger gets a request view with a redacted URL.
    app.use((req, res, next) => {
      const logReq = Object.create(req, { url: { value: redactUrl(req.url), writable: true } });
      return logger.logRouter(logReq, res, () => {
        req.requestMeta = logReq.requestMeta;
        req.traceId = logReq.traceId;
        req.traceMeta = logReq.traceMeta;
        next();
      });
    });

    // App info in headers.
    AppIdentHeaders.add(app, this.config);

    // Allow CORS.
    Cors.allow(app);

    // Parse body.
    const maxBodySize = this.config.server.maxBodySize;
    HttpRequest.parseBodyJson(app, maxBodySize);

    // Init routes.
    this.initRoutes(app);

    // Error handler: generic body for clients, details in the log only.
    app.use(errorHandler);

    // Start listening.
    await this.listen(app);
  }

  /**
   * Init routes.
   * @private
   * @param {object} app Express app.
   */
  initRoutes(app) {
    // Init controllers.
    this.controllers = new Controllers(this.config);
    const validators = new Validators(this.config);
    const validate = (name: string, method: string) => [validators.getHandler(name, method), validators.getValidationResultHandler()];

    // Test controller.
    app.get('/test/ping', this.controllers.getHandler('test', 'ping'));
    app.get('/test/ping_with_auth', this.controllers.getHandler('auth', 'basicAuth'), this.controllers.getHandler('test', 'ping'));

    app.get('/templates', this.controllers.getHandler('auth', 'basicAuth'), this.controllers.getHandler('link', 'getTemplates'));
    app.get(
      '/templates/:id',
      this.controllers.getHandler('auth', 'basicAuth'),
      validate('template', 'findById'),
      this.controllers.getHandler('link', 'findTemplateById'),
    );

    // Template write routes exist only when the external provider (the only template consumer) is configured.
    if (this.config.link_providers?.external) {
      app.post(
        '/templates',
        this.controllers.getHandler('auth', 'basicAuth'),
        validate('template', 'create'),
        this.controllers.getHandler('link', 'createTemplate'),
      );
      app.put(
        '/templates/:id',
        this.controllers.getHandler('auth', 'basicAuth'),
        validate('template', 'update'),
        this.controllers.getHandler('link', 'updateTemplate'),
      );
      app.delete(
        '/templates/:id',
        this.controllers.getHandler('auth', 'basicAuth'),
        validate('template', 'delete'),
        this.controllers.getHandler('link', 'deleteTemplate'),
      );
    }

    // Link controller.
    app.get('/:hash', validate('link', 'open'), this.controllers.getHandler('link', 'open'));
    app.get('/:hash/template', validate('link', 'getTemplate'), this.controllers.getHandler('link', 'getTemplate'));
    app.get('/link/:hash', validate('link', 'open'), this.controllers.getHandler('link', 'open'));
    app.post('/link', this.controllers.getHandler('auth', 'basicAuth'), validate('link', 'create'), this.controllers.getHandler('link', 'create'));
  }

  /**
   * Listen.
   * @private
   * @param {object} app Express app.
   */
  async listen(app) {
    return new Promise((resolve, reject) => {
      // Start server listening.
      const hostname = this.config.server.hostname;
      const port = this.config.server.port;
      this.server = app.listen(port, hostname, (error?: Error) => {
        // Express 5 passes listen errors (e.g. EADDRINUSE) to the callback instead of throwing.
        if (error) {
          return reject(error);
        }
        getLog().save('server-listening-started', `Server listening started at "http://${hostname}:${port}".`);
        resolve();
      });
    });
  }

  /**
   * Stop server.
   * @returns {Promise<void>}
   */
  async stop() {
    if (!this.server) {
      return;
    }

    await new Promise((resolve, reject) => {
      this.server.close((error) => {
        if (error) {
          return reject(error);
        }

        resolve(undefined);
      });
    });

    this.server = null;
  }
}

// Export.
export default Router;
