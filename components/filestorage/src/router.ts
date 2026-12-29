import path from 'node:path';

import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { asyncLocalStorageMiddleware } from '@liquio/back-core';

import { Cors } from './lib/cors';
import { AppIdentHeaders } from './lib/app_ident_headers';
import { HttpRequest } from './lib/http_request';
import { handleInvalidJsonBody } from './lib/invalid_json_body_handler';
import { Controllers } from './controllers';
import { Validators } from './validators';
import swaggerDocument from '../swagger.json';
import { getLog } from './lib/context';

/**
 * Router.
 */
export class Router {
  static singleton: Router;

  config: any;
  controllers: any;
  httpServer: any;

  /**
   * Route service constructor.
   * @param {object} config Config object.
   */
  constructor(config?: any) {
    // Singleton.
    if (!Router.singleton) {
      // Define params.
      this.config = config;
      this.controllers = {};

      // Init singleton.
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

    app.use(asyncLocalStorageMiddleware);

    // Save request info to log.
    app.use(getLog().logRouter.bind(getLog()));

    // App info in headers.
    AppIdentHeaders.add(app, this.config);

    // Allow CORS.
    Cors.allow(app);

    // Init routes.
    this.initRoutes(app);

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
    const getHandler = this.controllers.getHandler.bind(this.controllers);
    const validators = new Validators(this.config);
    const validate = (name: string, method: string, message?: string) => [
      validators.getHandler(name, method),
      validators.getValidationResultHandler(message),
    ];

    // Files controller - before body parsing.
    app.post('/files', getHandler('auth', 'basicAuth'), ...validate('files', 'upload'), getHandler('files', 'upload'));
    app.post('/files/uploadArchive', getHandler('auth', 'basicAuth'), ...validate('files', 'uploadArchive'), getHandler('files', 'uploadArchive'));

    // Parse body.
    const maxBodySize = this.config.server.maxBodySize;
    HttpRequest.parseBodyJson(app, maxBodySize);
    app.use(handleInvalidJsonBody);

    // Test controller.
    app.get('/test/ping', getHandler('test', 'ping'));
    app.get('/test/ping_with_auth', getHandler('auth', 'basicAuth'), ...validate('test', 'pingWithAuth'), getHandler('test', 'pingWithAuth'));
    app.get(
      '/test/file_provider',
      getHandler('auth', 'basicAuth'),
      ...validate('test', 'checkOpenstackProvider'),
      getHandler('test', 'checkOpenstackProvider'),
    );

    // Containers controller.
    app.get('/containers', getHandler('auth', 'basicAuth'), ...validate('containers', 'getAll'), getHandler('containers', 'getAll'));
    app.get('/containers/:id', getHandler('auth', 'basicAuth'), ...validate('containers', 'findById'), getHandler('containers', 'findById'));
    app.post('/containers', getHandler('auth', 'basicAuth'), ...validate('containers', 'create'), getHandler('containers', 'create'));
    app.put('/containers/:id', getHandler('auth', 'basicAuth'), ...validate('containers', 'update'), getHandler('containers', 'update'));
    app.delete(
      '/containers/:id',
      getHandler('auth', 'basicAuth'),
      ...validate('containers', 'delete', 'Can not delete.'),
      getHandler('containers', 'delete'),
    );

    // Files controller.
    app.get('/files', getHandler('auth', 'basicAuth'), ...validate('files', 'getAll'), getHandler('files', 'getAll'));
    app.get('/files/:id/info', getHandler('auth', 'basicAuth'), ...validate('files', 'findInfoById'), getHandler('files', 'findInfoById'));
    app.get('/files/:id', getHandler('auth', 'basicAuth'), ...validate('files', 'download'), getHandler('files', 'download'));
    app.get('/files/:id/preview', getHandler('auth', 'basicAuth'), ...validate('files', 'downloadPreview'), getHandler('files', 'downloadPreview'));
    app.get('/files/:ids/zip', getHandler('auth', 'basicAuth'), ...validate('files', 'downloadZip'), getHandler('files', 'downloadZip'));
    app.get(
      '/files/:id/p7s',
      getHandler('auth', 'basicAuth'),
      ...validate('files', 'getP7sSignatureByFileId'),
      getHandler('files', 'getP7sSignatureByFileId'),
    );
    app.put('/files/:id', getHandler('auth', 'basicAuth'), ...validate('files', 'update'), getHandler('files', 'update'));
    app.delete('/files/:id', getHandler('auth', 'basicAuth'), ...validate('files', 'delete', 'Can not delete.'), getHandler('files', 'delete'));
    app.post('/files/:id/copy', getHandler('auth', 'basicAuth'), ...validate('files', 'copy'), getHandler('files', 'copy'));
    app.post(
      '/files/asicmanifest',
      getHandler('auth', 'basicAuth'),
      ...validate('files', 'createAsicManifest'),
      getHandler('files', 'createAsicManifest'),
    );
    app.post('/files/asic', getHandler('auth', 'basicAuth'), ...validate('files', 'createAsice'), getHandler('files', 'createAsice'));
    app.post('/files/asice', getHandler('auth', 'basicAuth'), ...validate('files', 'createAsice'), getHandler('files', 'createAsice'));
    app.post('/files/asics', getHandler('auth', 'basicAuth'), ...validate('files', 'createAsics'), getHandler('files', 'createAsics'));
    app.head(
      '/files/:ids/p7s_metadata',
      getHandler('auth', 'basicAuth'),
      ...validate('files', 'getFileIdsWithP7s'),
      getHandler('files', 'getFileIdsWithP7s'),
    );

    // Signatures controller.
    app.get('/signatures', getHandler('auth', 'basicAuth'), ...validate('signatures', 'getAll'), getHandler('signatures', 'getAll'));
    app.get('/signatures/:id', getHandler('auth', 'basicAuth'), ...validate('signatures', 'findById'), getHandler('signatures', 'findById'));
    app.post('/signatures', getHandler('auth', 'basicAuth'), ...validate('signatures', 'create'), getHandler('signatures', 'create'));
    app.put('/signatures/:id', getHandler('auth', 'basicAuth'), ...validate('signatures', 'update'), getHandler('signatures', 'update'));
    app.delete(
      '/signatures/:id',
      getHandler('auth', 'basicAuth'),
      ...validate('signatures', 'delete', 'Can not delete.'),
      getHandler('signatures', 'delete'),
    );
    app.delete(
      '/signatures/file/:fileId',
      getHandler('auth', 'basicAuth'),
      ...validate('signatures', 'deleteByFileId', 'Can not delete.'),
      getHandler('signatures', 'deleteByFileId'),
    );

    // P7S signatures controller.
    app.get(
      '/p7s_signatures/:fileId/info',
      getHandler('auth', 'basicAuth'),
      ...validate('p7sSignatures', 'findInfoByFileId'),
      getHandler('p7sSignatures', 'findInfoByFileId'),
    );
    app.get(
      '/p7s_signatures/:id',
      getHandler('auth', 'basicAuth'),
      ...validate('p7sSignatures', 'findById'),
      getHandler('p7sSignatures', 'findById'),
    );
    app.post('/p7s_signatures', getHandler('auth', 'basicAuth'), ...validate('p7sSignatures', 'create'), getHandler('p7sSignatures', 'create'));
    app.put('/p7s_signatures/:id', getHandler('auth', 'basicAuth'), ...validate('p7sSignatures', 'update'), getHandler('p7sSignatures', 'update'));
    app.delete(
      '/p7s_signatures/:id',
      getHandler('auth', 'basicAuth'),
      ...validate('p7sSignatures', 'delete', 'Can not delete.'),
      getHandler('p7sSignatures', 'delete'),
    );
    app.delete(
      '/p7s_signatures/file/:fileId',
      getHandler('auth', 'basicAuth'),
      ...validate('p7sSignatures', 'deleteByFileId', 'Can not delete.'),
      getHandler('p7sSignatures', 'deleteByFileId'),
    );

    // Swagger.
    if (this.config.admin.swagger) {
      app.use('/swagger', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
    }

    // Show static.
    app.use(express.static(path.join(__dirname, 'static')));
  }

  /**
   * Listen.
   * @private
   * @param {object} app Express app.
   */
  async listen(app) {
    return new Promise<void>((resolve, reject) => {
      // Start server listening.
      const { hostname, port } = this.config.server;
      this.httpServer = app.listen(port, hostname, (error?: Error) => {
        // Express 5 passes listen errors (e.g. EADDRINUSE) to the callback instead of throwing.
        if (error) {
          return reject(error);
        }
        getLog().save('server-listening-started', { url: `http://${hostname}:${port}` });
        resolve();
      });
    });
  }
}
