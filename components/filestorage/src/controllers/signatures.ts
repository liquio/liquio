import { matchedData } from 'express-validator';

import { Controller } from './controller';
import { SignatureModel } from '../models/signature';
import { getLog } from '../lib/context';

/**
 * Signatures controller.
 */
export class SignaturesController extends Controller {
  static singleton: SignaturesController;

  signatureModel: SignatureModel;

  /**
   * Signatures controller constructor.
   * @param {object} config Config object.
   */
  constructor(config?: any) {
    // Define singleton.
    if (!SignaturesController.singleton) {
      super(config);
      this.signatureModel = new SignatureModel();
      SignaturesController.singleton = this;
    }
    return SignaturesController.singleton;
  }

  /**
   * Get all.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async getAll(req, res) {
    // Define params.
    const { offset, limit, file_id } = {
      offset: 0,
      limit: 20,
      ...matchedData<{ offset?: number; limit?: number; file_id?: string }>(req, { locations: ['query'] }),
    };
    const filter: any = {};
    if (file_id) {
      filter.file_id = file_id;
    }

    // Get signatures.
    let signaturesModelResponse;
    try {
      signaturesModelResponse = await this.signatureModel.getAll({
        offset,
        limit: Math.min(limit, this.config.pagination.maxLimit),
        filter,
      });
    } catch (error) {
      getLog().save('get-signatures-error', { error: error && error.message });
    }
    const { data: signatures, meta } = signaturesModelResponse || {};

    // Response.
    this.responseData(res, signatures, meta);
  }

  /**
   * Find by ID.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async findById(req, res) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });

    // Get signature.
    let signatureModelResponse;
    try {
      signatureModelResponse = await this.signatureModel.findById(id);
    } catch (error) {
      getLog().save('get-signature-by-id-error', { error: error && error.message });
    }
    const { data: signature } = signatureModelResponse || {};

    // Check.
    if (!signature) {
      return this.responseError(res, 'Not found.', 404);
    }

    // Response.
    this.responseData(res, signature);
  }

  /**
   * Create.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async create(req, res) {
    // Define params.
    const { fileId, signedData, signature, certificate, meta } = matchedData(req, { locations: ['body'] });
    const { user } = req.auth;

    // Get signatures.
    let signatureModelResponse;
    try {
      signatureModelResponse = await this.signatureModel.create({ fileId, signedData, signature, certificate, meta, user });
    } catch (error) {
      getLog().save('create-signature-error', { error: error && error.message });
    }
    const { data: createdSignature } = signatureModelResponse || {};

    // Check.
    if (!createdSignature) {
      return this.responseError(res, 'Can not create.', 500);
    }

    // Response.
    this.responseData(res, createdSignature);
  }

  /**
   * Update.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async update(req, res) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });
    const { fileId, signedData, signature, certificate, meta } = matchedData(req, { locations: ['body'] });
    const { user } = req.auth;

    // Get signatures.
    let signatureModelResponse;
    try {
      signatureModelResponse = await this.signatureModel.update(id, { fileId, signedData, signature, certificate, meta, user });
    } catch (error) {
      getLog().save('update-signature-error', { error: error && error.message });
    }
    const { data: updatedSignature } = signatureModelResponse || {};

    // Check.
    if (!updatedSignature) {
      return this.responseError(res, 'Can not update.', 500);
    }

    // Response.
    this.responseData(res, updatedSignature);
  }

  /**
   * Delete.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async delete(req, res) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });

    // Delete signature.
    let deletedRowsCountModelResponse;
    try {
      deletedRowsCountModelResponse = await this.signatureModel.delete(id);
    } catch (error) {
      getLog().save('delete-signature-error', { error: error && error.message });
    }
    const { data: deletedRowsCount } = deletedRowsCountModelResponse || {};

    // Check.
    if (typeof deletedRowsCount === 'undefined' || deletedRowsCount === 0) {
      return this.responseError(res, 'Can not delete.', 500);
    }

    // Response.
    this.responseData(res, { deletedRowsCount });
  }

  /**
   * Delete by file ID.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async deleteByFileId(req, res) {
    // Define params.
    const { fileId } = matchedData(req, { locations: ['params'] });

    // Delete signature.
    let deletedRowsCountModelResponse;
    try {
      deletedRowsCountModelResponse = await this.signatureModel.deleteByFileId(fileId);
    } catch (error) {
      getLog().save('delete-signature-by-file-id-error', { error: error && error.message });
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
