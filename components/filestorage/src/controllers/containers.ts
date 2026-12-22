import { matchedData } from 'express-validator';

import { Controller } from './controller';
import { ContainerModel } from '../models/container';
import { getLog } from '../lib/context';

/**
 * Containers controller.
 */
export class ContainersController extends Controller {
  static singleton: ContainersController;

  containerModel: ContainerModel;

  /**
   * Containers controller constructor.
   * @param {object} config Config object.
   */
  constructor(config?: any) {
    // Define singleton.
    if (!ContainersController.singleton) {
      super(config);
      this.containerModel = new ContainerModel();
      ContainersController.singleton = this;
    }
    return ContainersController.singleton;
  }

  /**
   * Get all.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async getAll(req, res) {
    // Define params.
    const { offset, limit, parent_id } = {
      offset: 0,
      limit: 20,
      ...matchedData<{ offset?: number; limit?: number; parent_id?: number }>(req, { locations: ['query'] }),
    };
    const filter: any = {};
    if (parent_id) {
      filter.parent_id = parent_id;
    }

    // Get containers.
    let containersModelResponse;
    try {
      containersModelResponse = await this.containerModel.getAll({
        offset,
        limit: Math.min(limit, this.config.pagination.maxLimit),
        filter,
      });
    } catch (error) {
      getLog().save('get-containers-error', { error: error && error.message });
    }
    const { data: containers, meta } = containersModelResponse || {};

    // Response.
    this.responseData(res, containers, meta);
  }

  /**
   * Find by ID.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async findById(req, res) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });

    // Get container.
    let containerModelResponse;
    try {
      containerModelResponse = await this.containerModel.findById(id);
    } catch (error) {
      getLog().save('get-container-by-id-error', { error: error && error.message });
    }
    const { data: container } = containerModelResponse || {};

    // Check.
    if (!container) {
      return this.responseError(res, 'Not found.', 404);
    }

    // Response.
    this.responseData(res, container);
  }

  /**
   * Create.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async create(req, res) {
    // Define params.
    const { name, description, parentId, meta } = matchedData(req, { locations: ['body'] });
    const { user } = req.auth;

    // Get containers.
    let containerModelResponse;
    try {
      containerModelResponse = await this.containerModel.create({ name, description, parentId, meta, user });
    } catch (error) {
      getLog().save('create-container-error', { error: error && error.message });
    }
    const { data: container } = containerModelResponse || {};

    // Check.
    if (!container) {
      return this.responseError(res, 'Can not create.', 500);
    }

    // Response.
    this.responseData(res, container);
  }

  /**
   * Update.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async update(req, res) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });
    const { name, description, parentId, meta } = matchedData(req, { locations: ['body'] });
    const { user } = req.auth;

    // Get containers.
    let containerModelResponse;
    try {
      containerModelResponse = await this.containerModel.update(id, { name, description, parentId, meta, user });
    } catch (error) {
      getLog().save('update-container-error', { error: error && error.message });
    }
    const { data: container } = containerModelResponse || {};

    // Check.
    if (!container) {
      return this.responseError(res, 'Can not update.', 500);
    }

    // Response.
    this.responseData(res, container);
  }

  /**
   * Delete.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async delete(req, res) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });

    // Delete container.
    let deletedRowsCountModelResponse;
    try {
      deletedRowsCountModelResponse = await this.containerModel.delete(id);
    } catch (error) {
      getLog().save('delete-container-error', { error: error && error.message });
    }
    const { data: deletedRowsCount } = deletedRowsCountModelResponse || {};

    // Check.
    if (typeof deletedRowsCount === 'undefined' || deletedRowsCount === 0) {
      return this.responseError(res, 'Can not delete.', 500);
    }

    // Response.
    this.responseData(res, { deletedRowsCount });
  }
}
