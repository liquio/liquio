// Import.
import { matchedData } from 'express-validator';

import { getLog } from '../lib/context';
import { LinkNotFoundError } from '../lib/errors';
import { describeOptions } from '../lib/log_redact';
import { setFileSafetyHeaders } from '../lib/stream_response';
import Controller from './controller';
import FileConverterService from '../lib/file_converter';
import LinkGenerator from '../lib/link_generator';
import LinkProviders from '../lib/link_providers';
import Qr from '../lib/qr';
import TemplateModel from '../models/template';

/**
 * Link controller.
 */
class LinkController extends Controller {
  /**
   * Link controller constructor.
   * @param {object} config Config object.
   */
  constructor(config) {
    super(config);

    // Define singleton.
    if (!LinkController.singleton) {
      this.linkGenerator = new LinkGenerator(config.link_generator);
      this.linkProviders = new LinkProviders(config.link_providers);
      this.templateModel = new TemplateModel();
      this.qr = new Qr();
      this.fileConverter = new FileConverterService();
      LinkController.singleton = this;
    }
    return LinkController.singleton;
  }

  /**
   * Create.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async create(req, res) {
    // Define params.
    const { qr } = matchedData<{ qr?: string }>(req, { locations: ['query'] });
    const { type, options, small, definedHash } = matchedData<{
      type: string;
      options: Record<string, unknown>;
      small?: boolean | null;
      definedHash?: string;
    }>(req, { locations: ['body'] });
    const linkProvider = this.linkProviders.list[type];
    const isValidOptions = linkProvider && linkProvider.isValidOptions(options);

    // Check.
    if (!linkProvider) {
      getLog().save('create-link-error', {
        type,
        options: describeOptions(options),
        message: 'Provider not found for this type.',
      });
      return this.responseError(res, 'Provider not found for this type.', 400);
    }
    if (!isValidOptions) {
      getLog().save('create-link-error', { type, options: describeOptions(options), message: 'Invalid provider options.' });
      return this.responseError(res, 'Invalid provider options.', 400);
    }

    // Create persist link.
    let link;
    try {
      if (definedHash && (await this.linkGenerator.findLinkByHash(definedHash))) {
        return this.responseError(res, 'Already exists.', 400);
      }

      link = await this.linkGenerator.generateLinkByData({ type, options, small, definedHash });
    } catch (error) {
      getLog().save('link-generation-error', {
        type,
        options: describeOptions(options),
        small,
        hasDefinedHash: !!definedHash,
        error: error && error.message,
      });
      return this.responseError(res, "Can't generate link.");
    }

    // Generate QR if need it.
    let qrCode;
    try {
      qrCode = await this.qr.getByType(link, qr);
    } catch (error) {
      getLog().save('qr-generation-error', { error: error && error.message });
    }

    // Response.
    this.responseData(res, qrCode ? { link, qrCode } : link, 200, { skipLog: true });
  }

  /**
   * Open.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async open(req, res) {
    // Define params.
    const { hash } = matchedData<{ hash: string }>(req, { locations: ['params'] });
    const {
      response_type: responseType,
      show_in_browser: _showInBrowser,
      convert: _convert,
      source_format: sourceFormat,
      target_format: targetFormat,
    } = matchedData<{
      response_type?: string;
      show_in_browser?: string;
      convert?: string;
      source_format?: string;
      target_format?: string;
    }>(req, { locations: ['query'] });
    const showInBrowser = _showInBrowser === 'true' ? true : false;
    const convert = _convert === 'true' ? true : false;

    let data;
    try {
      data = await this.linkGenerator.defineDataByLink(hash);
    } catch (error) {
      getLog().save('open-link-parse-data-error', { error: error && error.message });
      return this.responseError(res, 'Wrong URL.', error instanceof LinkNotFoundError ? error.httpStatusCode : 500);
    }
    const { type, options } = data;
    const linkProvider = this.linkProviders.list[type];

    // Check.
    if (!linkProvider) {
      getLog().save('open-link-error', { type, options: describeOptions(options), message: 'Provider not found.' });
      return this.responseError(res, 'Provider not found.');
    }

    // Open and convert.
    if (convert) {
      return this.#openAndConvert(linkProvider, options, res, responseType, { showInBrowser, sourceFormat, targetFormat });
    }

    // Open.
    try {
      await linkProvider.open(options, res, responseType, { showInBrowser });
    } catch (error) {
      getLog().save('open-link-error', { type, options: describeOptions(options), message: error.message });
      if (!res.headersSent) {
        return this.responseError(res, 'Provider error.');
      }
    }
  }

  /**
   * Get template.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async getTemplate(req, res) {
    // Define params.
    const { hash } = matchedData<{ hash: string }>(req, { locations: ['params'] });
    const { response_type: responseType } = matchedData<{ response_type?: string }>(req, { locations: ['query'] });
    let data;
    try {
      data = await this.linkGenerator.defineDataByLink(hash);
    } catch (error) {
      getLog().save('open-link-template-parse-data-error', { error: error && error.message });
      return this.responseError(res, 'Wrong URL.', error instanceof LinkNotFoundError ? error.httpStatusCode : 500);
    }
    const { type, options } = data;
    const linkProvider = this.linkProviders.list[type];

    // Check.
    if (!linkProvider) {
      getLog().save('open-link-template-error', { type, options: describeOptions(options), message: 'Provider not found.' });
      return this.responseError(res, 'Provider not found.');
    }

    // Open.
    try {
      await linkProvider.getTemplate(options, res, responseType);
    } catch (error) {
      getLog().save('open-link-template-error', { type, options: describeOptions(options), message: error.message });
      if (!res.headersSent) {
        return this.responseError(res, 'Provider error.');
      }
    }
  }

  /**
   * Get templates.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async getTemplates(req, res) {
    // Get templates.
    try {
      const templates = await this.templateModel.getAll();

      // Response.
      return this.responseData(res, templates);
    } catch (error) {
      getLog().save('get-templates-error', { error: error && error.message });
      return this.responseError(res, "Can't get templates.");
    }
  }

  /**
   * Find template by id.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async findTemplateById(req, res) {
    // Find template.
    try {
      const { id } = matchedData<{ id: number }>(req, { locations: ['params'] });
      const template = await this.templateModel.findById(id);

      // Response.
      return this.responseData(res, template);
    } catch (error) {
      getLog().save('find-template-by-id-error', { error: error && error.message });
      return this.responseError(res, "Can't find template.");
    }
  }

  /**
   * Create template.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async createTemplate(req, res) {
    // Create template.
    try {
      const template = await this.templateModel.create(matchedData(req, { locations: ['body'] }));

      // Response.
      return this.responseData(res, template);
    } catch (error) {
      getLog().save('create-template-error', { error: error && error.message });
      return this.responseError(res, "Can't create template.");
    }
  }

  /**
   * Update template.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async updateTemplate(req, res) {
    // Update template.
    try {
      const { id } = matchedData<{ id: number }>(req, { locations: ['params'] });
      const template = await this.templateModel.update(id, matchedData(req, { locations: ['body'] }));

      // Response.
      return this.responseData(res, template);
    } catch (error) {
      getLog().save('update-template-error', { error: error && error.message });
      return this.responseError(res, "Can't update template.");
    }
  }

  /**
   * Delete template.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async deleteTemplate(req, res) {
    // Delete template.
    try {
      const { id } = matchedData<{ id: number }>(req, { locations: ['params'] });
      const template = await this.templateModel.findById(id);
      if (!template) {
        return this.responseError(res, "Can't find template.");
      }

      await this.templateModel.delete(id);

      // Response.
      return this.responseData(res, {});
    } catch (error) {
      getLog().save('delete-template-error', { error: error && error.message });
      return this.responseError(res, "Can't delete template.");
    }
  }

  /**
   * Open and convert file.
   * Gets file stream from provider, converts it to target format and streams to client.
   * @param {object} linkProvider Link provider instance.
   * @param {object} options Provider options.
   * @param {object} res HTTP response.
   * @param {string} responseType Response type.
   * @param {object} additionalOptions Additional options.
   * @param {boolean} additionalOptions.showInBrowser Should show file in browser.
   * @param {string} additionalOptions.sourceFormat Source file format.
   * @param {string} additionalOptions.targetFormat Target file format.
   */
  async #openAndConvert(linkProvider, options, res, responseType, { showInBrowser, sourceFormat, targetFormat }) {
    // Check formats.
    if (!sourceFormat || !targetFormat) {
      getLog().save('open-and-convert-missing-formats', {
        sourceFormat,
        targetFormat,
      });
      return this.responseError(res, 'Source and target formats are required.', 400);
    }

    // Get file stream from provider.
    let incomingFileStream;
    try {
      incomingFileStream = await linkProvider.getFileStream(options);

      // Check if provider supports file stream.
      if (!incomingFileStream) {
        getLog().save('open-and-convert-error', {
          options: describeOptions(options),
          message: 'Provider does not support file stream.',
        });
        return this.responseError(res, 'File conversion not supported for this provider.', 400);
      }
    } catch (error) {
      getLog().save('open-and-convert-get-stream-error', {
        options: describeOptions(options),
        error: error?.message,
      });
      return this.responseError(res, 'Failed to get file stream.');
    }

    // Convert file.
    let convertedStream;
    try {
      // Generate filename for logging.
      const fileName = `file_${options.fileId || 'unknown'}.${sourceFormat}`;
      convertedStream = await this.fileConverter.convertByStream(incomingFileStream, {
        fileName,
        sourceFormat,
        targetFormat,
      });
    } catch (error) {
      getLog().save('open-and-convert-conversion-error', {
        options: describeOptions(options),
        sourceFormat,
        targetFormat,
        error: error?.message,
      });
      return this.responseError(res, 'File conversion failed.');
    }

    // Stream to client.
    try {
      const handleStreamError = (error) => {
        getLog().save('open-and-convert-stream-error', {
          error: error?.message,
          options: describeOptions(options),
        });
      };

      // Set headers.
      setFileSafetyHeaders(res);
      if (showInBrowser) {
        res.setHeader('Content-Disposition', 'inline');
      }

      convertedStream.on('error', handleStreamError).pipe(res).on('error', handleStreamError);
    } catch (error) {
      getLog().save('open-and-convert-pipe-error', {
        options: describeOptions(options),
        error: error?.message,
      });
      return this.responseError(res, 'Failed to stream converted file.');
    }
  }
}

// Export.
export default LinkController;
