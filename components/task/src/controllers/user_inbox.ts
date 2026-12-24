import { matchedData } from 'express-validator';

import { Controller } from './controller';
import { UserInboxModel } from '../models/user_inbox';
import { UserInboxEntity } from '../entities/user_inbox';
import { DownloadToken } from '../lib/download_token';
import { StorageService } from '../services/storage';
import { Eds } from '../lib/eds';
import { getLog, getModels } from '../lib/context';

interface InboxAttachment {
  link: string;
  hasP7sSignature?: boolean;
  downloadToken?: string;
}

interface InboxListItem extends UserInboxEntity {
  fileType?: string;
  signature?: unknown;
  hasP7sSignature?: boolean;
  downloadToken?: string;
  generatedAttachments?: InboxAttachment[];
  metaToSave?: Record<string, unknown>;
}

/**
 * User inbox controller.
 */
export class UserInboxController extends Controller {
  private static singleton: UserInboxController;

  userInboxModel: any;
  downloadToken: any;
  storageService: any;
  eds: any;

  /**
   * User inbox controller constructor.
   * @param {object} config Config object.
   */
  constructor(config) {
    // Define singleton.
    if (!UserInboxController.singleton) {
      super(config);
      this.userInboxModel = new UserInboxModel();
      this.downloadToken = new DownloadToken(config.download_token);
      this.storageService = new StorageService();
      this.eds = new Eds(config.eds);
      UserInboxController.singleton = this;
    }
    return UserInboxController.singleton;
  }

  /**
   * Get all.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async getAll(req, res) {
    // Define params.
    const userId = this.getRequestUserId(req);

    const queryData = matchedData(req, { locations: ['query'] });
    const sort = queryData.sort || {};
    const filters = queryData.filters || {};

    const { page, count } = queryData;

    // Get user inboxes.
    let userInboxesEntities;
    try {
      userInboxesEntities = await this.userInboxModel.getByUserId(userId, {
        currentPage: page,
        perPage: count,
        sort: sort,
        filters: filters,
      });
      userInboxesEntities.data = this.filterResponse(userInboxesEntities.data, true);
    } catch (error) {
      getLog().save('user-inbox-controller|get-all|get-from-db-error', { error: error?.toString(), stack: error.stack }, 'error');
      return this.responseError(res, error);
    }

    try {
      if (Array.isArray(userInboxesEntities.data)) {
        await this.addFileInfo(userInboxesEntities.data, userId);
      }
    } catch (error) {
      getLog().save('user-inbox-controller|get-all|prepare-error', { error: error?.toString(), stack: error.stack }, 'error');
      return this.responseError(res, error);
    }

    this.responseData(res, userInboxesEntities, true);
  }

  /**
   * Adds file info to the inboxes of the list. Everything is matched by document or file ID:
   * cached inboxes skip the lookups, so positions in the page don't line up with their results.
   */
  private async addFileInfo(inboxes: InboxListItem[], userId: string): Promise<void> {
    const files = (await Promise.all(inboxes.map((inbox) => this.findInboxFile(inbox)))).filter(Boolean);

    const unflaggedFileIds: string[] = [];
    for (const { inbox, fileId } of files) {
      if (inbox.meta.hasP7sSignature == null) {
        unflaggedFileIds.push(fileId);
      }
      unflaggedFileIds.push(...inbox.generatedAttachments.filter((a) => a.hasP7sSignature === undefined).map((a) => a.link));
    }
    const p7sFileIds = await this.getP7sFileIds(unflaggedFileIds.filter(Boolean));

    for (const { inbox, fileId, isCached } of files) {
      inbox.signature = isCached ? inbox.meta.signature : await this.getSignatureInfo(inbox.documentId);
      inbox.hasP7sSignature = inbox.meta.hasP7sSignature ?? p7sFileIds.has(fileId);
      inbox.downloadToken = this.downloadToken.generate(fileId, userId);
      for (const attachment of inbox.generatedAttachments) {
        attachment.hasP7sSignature ??= p7sFileIds.has(attachment.link);
        attachment.downloadToken = this.downloadToken.generate(attachment.link, userId);
      }

      if (!isCached) {
        this.saveMeta(inbox, fileId);
      }
    }
  }

  /**
   * Finds the file of an inbox and its generated attachments. Resolves to nothing for an inbox whose document
   * is missing or has no file: it stays in the list, without file info and without caching.
   */
  private async findInboxFile(inbox: InboxListItem): Promise<{ inbox: InboxListItem; fileId: string; isCached: boolean } | undefined> {
    const { meta } = inbox;
    // Add more checks in future if new calculated fields used.
    const isCached = !!(meta.fileType && meta.generatedAttachments?.every((a) => !!a.link) && meta.fileId);
    const document = isCached ? undefined : await getModels().document.findById(inbox.documentId);

    if (!isCached && !document?.fileId) {
      inbox.hasP7sSignature = false;
      inbox.generatedAttachments = [];
      return;
    }

    inbox.fileType = isCached ? meta.fileType : document.fileType;
    inbox.generatedAttachments =
      meta.generatedAttachments || (await getModels().documentAttachment.getByDocumentId(inbox.documentId)).filter((a) => a.isGenerated);

    return { inbox, fileId: isCached ? meta.fileId : document.fileId, isCached };
  }

  private async getSignatureInfo(documentId: string): Promise<unknown> {
    const [documentSignature] = await getModels().documentSignature.getByDocumentId(documentId);

    try {
      const [signature] = documentSignature?.signature ? JSON.parse(documentSignature.signature) || [] : [];
      return signature && (await this.eds.getSignatureInfo(signature));
    } catch (error) {
      getLog().save('user-inbox-get-signature-info-error', { error: (error && error.message) || error }, 'warn');
    }
  }

  private async getP7sFileIds(fileIds: string[]): Promise<Set<string>> {
    const p7sMeta = fileIds.length > 0 ? await this.storageService.provider.getP7sMetadata(fileIds) : [];
    return new Set(p7sMeta.map((v) => v.file_id));
  }

  /**
   * Caches the calculated file info in the background: the list is complete without it.
   */
  private saveMeta(inbox: InboxListItem, fileId: string): void {
    inbox.metaToSave = {
      hasP7sSignature: inbox.hasP7sSignature,
      signature: inbox.signature,
      fileType: inbox.fileType,
      fileId,
      generatedAttachments: inbox.generatedAttachments.map((a) => ({ ...a, downloadToken: undefined })),
    };

    this.userInboxModel.setMeta(inbox.id, inbox.metaToSave, { silent: true }).catch((error: Error) => {
      getLog().save('user-inbox-set-meta-error', { id: inbox.id, error: error?.message }, 'warn');
    });
  }

  /**
   * Get unread count.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async getUnreadCount(req, res) {
    // Define params.
    const userId = this.getRequestUserId(req);

    // Get user inboxes unread count.
    let inboxesUnreadCount;
    try {
      inboxesUnreadCount = await this.userInboxModel.getUnreadCountByUserId(userId);
    } catch (error) {
      return this.responseError(res, error);
    }

    this.responseData(res, inboxesUnreadCount);
  }

  /**
   * Set is read.
   * @param {object} req HTTP request.
   * @param {object} res HTTP response.
   */
  async setIsRead(req, res) {
    // Define params.
    const { id } = req.params;
    const userId = this.getRequestUserId(req);

    // Get by ID.
    let userInbox;
    try {
      userInbox = await this.userInboxModel.findById(id);
    } catch (error) {
      return this.responseError(res, error);
    }

    // Check if not exist.
    if (!userInbox) {
      return this.responseError(res, 'User inbox not found.', 404);
    }

    // Check access.
    if (userInbox.userId !== userId) {
      return this.responseError(res, 'User do not have access to this inbox.', 403);
    }

    // Set is read.
    try {
      await this.userInboxModel.setIsRead(id);
    } catch (error) {
      return this.responseError(res, error);
    }

    this.responseData(res, true);
  }
}
