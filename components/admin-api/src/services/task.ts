import querystring from 'querystring';

import { AppInfo, getTraceId } from '@liquio/back-core';

import { HttpRequest } from '../lib/http_request';
import { getConfig, getLog } from '../lib/context';
import { ErrorWithHttpStatusCode } from '../lib/errors';

// Constants.
const ROUTES = {
  getWorkflowLogs: '/workflow-logs',
  getWorkflowsByElastic: '/workflows/elastic-filtered',
  unitAccess: '/unit-access',
  deleteRegisterCache: '/register/cache',
  ping: '/test/ping',
  pingServices: '/test/ping/services?full=true',
};

/**
 * Task service.
 */
export class TaskService {
  private static singleton: TaskService;

  public server: string;
  public port: number;
  public token: string;
  public timeout: number;
  public appInfo: AppInfo;

  /**
   * Register constructor.
   */
  constructor() {
    // Define singleton.
    if (!TaskService.singleton) {
      this.server = getConfig().task.server;
      this.port = getConfig().task.port;
      this.token = getConfig().task.token;
      this.timeout = getConfig().task.timeout || 15000;
      this.appInfo = new AppInfo();

      TaskService.singleton = this;
    }

    // Return singleton.
    return TaskService.singleton;
  }

  get headers() {
    return {
      'x-trace-id': getTraceId(),
      'x-trace-service': this.appInfo.name,
    };
  }

  /**
   * Get workflows by elastic.
   * @param {object} params Params.
   * @returns {Promise<object[]>}
   */
  async getWorkflowsByElastic(params) {
    const query = this.queryParamsToString(params);

    const response = await HttpRequest.send({
      url: `${this.server}:${this.port}${ROUTES.getWorkflowsByElastic}?${query}`,
      method: HttpRequest.Methods.GET,
      headers: {
        ...this.headers,
        'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
        Authorization: this.token,
      },
      timeout: this.timeout,
    });

    getLog().save('task-service-elastic-response', response);

    return response;
  }

  /**
   * Get workflow logs by workflow ID.
   * @param {object} params Params.
   * @param {number} params.parentId Parent ID.
   * @param {number} params.offset Offset.
   * @param {number} params.limit Limit.
   * @returns {Promise<object[]>}
   */
  async getWorkflowLogsByWorkflowId(id, token) {
    const response = await HttpRequest.send({
      url: `${this.server}:${this.port}${ROUTES.getWorkflowLogs}/${id}`,
      method: HttpRequest.Methods.GET,
      headers: {
        ...this.headers,
        'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
        token: token,
      },
      timeout: this.timeout,
    });

    return response;
  }

  /**
   * Get unit access.
   * @param {object} params Params.
   * @returns {Promise<object[]>}
   */
  async getUnitAccess(params) {
    try {
      const query = this.queryParamsToString(params);

      const { response, body } = await HttpRequest.send(
        {
          url: `${this.server}:${this.port}${ROUTES.unitAccess}?${query}`,
          method: HttpRequest.Methods.GET,
          headers: {
            ...this.headers,
            'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
            Authorization: this.token,
          },
          timeout: this.timeout,
        },
        true,
      );

      return this.checkUnitAccessResponse(response, body);
    } catch (error) {
      this.handleError('task-request-get-unit-access-error', error);
    }
  }

  /**
   * Find unit access by ID.
   * @param {number} id ID.
   * @returns {Promise<object>}
   */
  async findUnitAccessById(id) {
    try {
      const { response, body } = await HttpRequest.send(
        {
          url: `${this.server}:${this.port}${ROUTES.unitAccess}/${id}`,
          method: HttpRequest.Methods.GET,
          headers: {
            ...this.headers,
            'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
            Authorization: this.token,
          },
          timeout: this.timeout,
        },
        true,
      );

      return this.checkUnitAccessResponse(response, body);
    } catch (error) {
      this.handleError('task-request-find-unit-access-error', error);
    }
  }

  /**
   * Create unit access.
   * @param {object} data Date.
   * @returns {Promise<object>}
   */
  async createUnitAccess(data) {
    try {
      const { response, body } = await HttpRequest.send(
        {
          url: `${this.server}:${this.port}${ROUTES.unitAccess}`,
          method: HttpRequest.Methods.POST,
          headers: {
            ...this.headers,
            'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
            Authorization: this.token,
          },
          json: true,
          body: data,
          timeout: this.timeout,
        },
        true,
      );

      return this.checkUnitAccessResponse(response, body);
    } catch (error) {
      this.handleError('task-request-post-unit-access-error', error);
    }
  }

  /**
   * Update unit access by ID.
   * @param {number} id ID.
   * @param {object} data Data.
   * @returns {Promise<object>}
   */
  async updateUnitAccessById(id, data) {
    try {
      const { response, body } = await HttpRequest.send(
        {
          url: `${this.server}:${this.port}${ROUTES.unitAccess}/${id}`,
          method: HttpRequest.Methods.PUT,
          headers: {
            ...this.headers,
            'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
            Authorization: this.token,
          },
          json: true,
          body: data,
          timeout: this.timeout,
        },
        true,
      );

      return this.checkUnitAccessResponse(response, body);
    } catch (error) {
      this.handleError('task-request-put-unit-access-error', error);
    }
  }

  /**
   * Delete unit access by ID.
   * @param {number} id ID.
   * @returns {Promise<object>}
   */
  async deleteUnitAccessById(id) {
    try {
      const { response, body } = await HttpRequest.send(
        {
          url: `${this.server}:${this.port}${ROUTES.unitAccess}/${id}`,
          method: HttpRequest.Methods.DELETE,
          headers: {
            ...this.headers,
            'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
            Authorization: this.token,
          },
          timeout: this.timeout,
        },
        true,
      );

      return this.checkUnitAccessResponse(response, body);
    } catch (error) {
      this.handleError('task-request-delete-unit-access-error', error);
    }
  }

  /**
   * Delete register cache.
   * @returns {Promise<Object>}
   */
  async deleteRegisterCache() {
    try {
      const response = await HttpRequest.send({
        url: `${this.server}:${this.port}${ROUTES.deleteRegisterCache}`,
        method: HttpRequest.Methods.DELETE,
        headers: {
          ...this.headers,
          'Content-Type': HttpRequest.ContentTypes.CONTENT_TYPE_JSON,
          Authorization: this.token,
        },
        timeout: this.timeout,
      });

      return this.prepareResponse(response);
    } catch (error) {
      this.handleError('task-request-delete-register-cache-error', error);
    }
  }

  /**
   * Send ping request.
   * @returns {Promise<{}>}
   */
  async sendPingRequest() {
    const fullResponse = true;

    try {
      let responseData = await HttpRequest.send(
        {
          url: `${this.server}:${this.port}${ROUTES.ping}`,
          method: HttpRequest.Methods.GET,
          headers: { ...this.headers },
        },
        fullResponse,
      );
      getLog().save('send-ping-request-to-bpmn-task-id', responseData);

      const version = responseData && responseData.response && responseData.response.headers && responseData.response.headers.version;
      const customer = responseData && responseData.response && responseData.response.headers && responseData.response.headers.customer;
      const environment = responseData && responseData.response && responseData.response.headers && responseData.response.headers.environment;
      const body = responseData && responseData.response && JSON.parse(responseData.response.body || '{}');
      return { version, body, customer, environment };
    } catch (error) {
      getLog().save('send-ping-request-to-bpmn-task-error', error.message);
    }
  }

  /**
   * Send ping request.
   * @returns {Promise<{}>}
   */
  async pingServices() {
    try {
      let response = await HttpRequest.send({
        url: `${this.server}:${this.port}${ROUTES.pingServices}`,
        method: HttpRequest.Methods.GET,
        headers: { ...this.headers, Authorization: this.token },
      });
      getLog().save('task-request-send-ping-services', response);

      return response;
    } catch (error) {
      getLog().save('task-request-send-ping-services-error', error.message);
    }
  }

  /**
   * Prepare response.
   * @private
   * @param {object} response HTTP Response.
   * @returns {object}
   */
  prepareResponse(response) {
    if (typeof response.data !== 'undefined') {
      return response.data;
    }
  }

  /**
   * Check unit access response.
   * @private
   * @param {object} response HTTP Response.
   * @param {object} body Response body.
   * @returns {object}
   */
  checkUnitAccessResponse(response, body) {
    if (response.status >= 400) {
      const error = new ErrorWithHttpStatusCode(body?.error?.message || 'Task request failed.');
      error.httpStatusCode = response.status;
      throw error;
    }

    return this.prepareResponse(body);
  }

  /**
   * Handle error.
   * @private
   * @param {string} logName Log name.
   * @param {object} error Error.
   * @returns {object}
   */
  handleError(logName, error) {
    if (error instanceof ErrorWithHttpStatusCode) {
      getLog().save(logName, { status: error.httpStatusCode, message: error.message });
      throw error;
    }

    let message;
    try {
      message = JSON.parse(error.message);
    } catch {
      message = error;
    }

    getLog().save(logName, message && ((message.error && message.error.message) || message));
    if (message.error && message.error.message) {
      throw new Error(message.error.message);
    }

    throw new Error(message);
  }

  /**
   * Convert object params to string params.
   * @private
   * @param {object} queryParams Query params object.
   * @returns {string}
   */
  queryParamsToString(queryParams) {
    return encodeURI(
      Object.entries(queryParams)
        .filter((value) => typeof value[1] !== 'undefined')
        .map((value) => {
          if (Array.isArray(value[1])) {
            return querystring.stringify({ [value[0]]: value[1] }, null, '[]=');
          } else if (typeof value[1] === 'object' && value[0] === 'filters') {
            return Object.keys(value[1])
              .map(function (key) {
                return `filters[${key}]=${value[1][key]}`;
              })
              .join('&');
          } else if (typeof value[1] === 'object' && value[0] === 'sort') {
            return Object.keys(value[1])
              .map(function (key) {
                return `sort[${key}]=${value[1][key]}`;
              })
              .join('&');
          } else if (typeof value[1] === 'object') {
            return `${value[0]}=${JSON.stringify(value[1])}`;
          }

          return `${value[0]}=${value[1]}`;
        })
        .join('&'),
    );
  }
}
