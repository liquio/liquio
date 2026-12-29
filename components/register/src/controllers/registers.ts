import { matchedData } from 'express-validator';
import { Sandbox } from '@liquio/back-core';

import { Request, Response } from '../router';
import Stream from '../lib/stream';
import Controller from './controller';
import RegisterModel from '../models/register';
import KeyModel from '../models/key';
import RecordModel from '../models/record';
import RegisterBusiness from '../businesses/register';
import { RegisterStreamImportBusiness } from '../businesses/register_stream_import';
import { ImportUpload, parseUploadLimit, receiveImportUpload } from '../lib/import_upload';
import { ExportAccess, isKeyExportable, projectRecordsForExport, resolveExportAccess } from '../lib/export_access';
import { RECORD_SEPARATOR, REGISTER_SEPARATOR, formatEndMark } from '../lib/register_stream_format';

// Constants.
const DB_ERROR_KEYS_EXIST = 'violates foreign key constraint "keys_register_id_fkey" on table "keys"';

/**
 * Writes a chunk. When the response cannot take more, resolves once the chunk is flushed or the response is closed.
 * Does not wait for `drain`: Node counts text in bytes for the response and in characters for the socket, and with
 * multibyte text can fail to emit it.
 */
const writeAndWait = (res: Response, chunk: string): Promise<void> =>
  new Promise((resolve) => {
    const done = () => {
      res.off('close', done);
      resolve();
    };
    res.on('close', done);
    const flushed = (error?: Error | null) => {
      // A failed write means a lost connection: `close` follows, and until then the response does not show it.
      if (!error) done();
    };
    if (res.write(chunk, flushed)) done();
  });

/**
 * Registers controller.
 */
export default class RegistersController extends Controller {
  static singleton: RegistersController;

  registerModel: RegisterModel;
  keyModel: KeyModel;
  recordModel: RecordModel;
  registerBusiness: RegisterBusiness;
  registerStreamImportBusiness: RegisterStreamImportBusiness;
  sandbox: Sandbox;

  /**
   * Registers controller constructor.
   * @param {object} config Config object.
   * @return {RegistersController | *}
   */
  constructor(config) {
    // Define singleton.
    if (!RegistersController.singleton) {
      super(config);
      this.registerModel = RegisterModel.getInstance();
      this.keyModel = KeyModel.getInstance();
      this.recordModel = RecordModel.getInstance();
      this.registerBusiness = new RegisterBusiness(config);
      this.sandbox = Sandbox.getInstance();
      this.registerStreamImportBusiness = new RegisterStreamImportBusiness(config);
      RegistersController.singleton = this;
    }

    return RegistersController.singleton;
  }

  /**
   * Get all.
   */
  async getAll(req: Request, res: Response) {
    // Define params.
    const {
      offset,
      limit,
      parent_id: parentId,
      id,
      key_id: keyId,
      name,
    } = {
      offset: 0,
      limit: 20,
      ...matchedData(req, { locations: ['query'] }),
    } as any;

    const filter: { id?: number; parent_id?: number; ['$keys.id$']?: number; name?: string } = {};
    if (id) filter.id = id;
    if (parentId) filter.parent_id = parentId;
    if (keyId) filter['$keys.id$'] = keyId;
    if (name) filter.name = name;

    // Get registers.
    let registersModelResponse;
    try {
      registersModelResponse = await this.registerModel.getAll({
        offset: offset,
        limit: Math.min(limit, this.config.pagination.maxLimit),
        filter,
      });
    } catch (error) {
      this.log.save('get-registers-error', { error: error && error.message });
    }
    const { data: registers, meta } = registersModelResponse || {};

    this.responseData(res, registers, meta);
  }

  /**
   * Find by ID.
   */
  async findById(req: Request, res: Response) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });

    // Get register.
    let registerModelResponse;
    try {
      registerModelResponse = await this.registerModel.findById(id);
    } catch (error) {
      this.log.save('get-register-by-id-error', { error: error && error.message });
    }
    const { data: register } = registerModelResponse || {};

    // Check.
    if (!register) return this.responseError(res, 'Not found.', 404);

    this.responseData(res, register);
  }

  /** Omit keys the caller must not read from a data export (logged). */
  private filterExportableKeys(keys: any[] = []): any[] {
    return keys.filter((key) => {
      if (isKeyExportable(key)) return true;
      this.log.save('export-key-not-readable', { keyId: key?.id, registerId: key?.registerId });
      return false;
    });
  }

  /**
   * Export by ID.
   */
  async export(req: Request, res: Response) {
    // Define params.
    const { id: registerId } = matchedData(req, { locations: ['params'] });
    const { with_data: withData, file, key_ids: keyIds } = matchedData(req, { locations: ['query'] });

    if (!registerId) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-id-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    // Get register.
    let registerModelResponse;
    try {
      registerModelResponse = await this.registerModel.findById(registerId);
    } catch {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-find-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }
    const { data: register } = registerModelResponse || {};

    // Check register exist.
    if (!register) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-existence-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    // Get all keys.
    let keysModelResponse;
    try {
      keysModelResponse = await this.keyModel.getAll({
        offset: 0,
        limit: null,
        filter: {
          register_id: registerId,
          ...(keyIds ? { id: keyIds.split(',').map((keyId) => parseInt(keyId, 10)) } : {}),
        },
      });
    } catch (error) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-keys-error', error);
      return this.responseError(res, errorObject.message, errorObject.code);
    }
    const { data: registerKeysData, meta: registerKeysMeta } = keysModelResponse || {};
    register.keys = { data: registerKeysData, count: registerKeysMeta.count };

    // Export rights: trusted callers get the full dump, everyone else projected output.
    let exportAccess: ExportAccess;
    try {
      exportAccess = resolveExportAccess(req, this.config);
    } catch (error) {
      this.log.save('export-access-config-error', { error: error?.message });
      return this.responseError(res, 'Server access configuration is invalid.', 500);
    }
    if (withData && !exportAccess.full) {
      register.keys.data = this.filterExportableKeys(register.keys.data);
      register.keys.count = register.keys.data.length;
    }

    // Define register without data.
    const registerWithoutData = JSON.parse(JSON.stringify(register));

    if (withData) {
      for (const index in register.keys.data) {
        const key = register.keys.data[index];

        // Backward compatibility: remove after implementation on bpmn-admin.
        key.lock = key?.accessMode === 'read_only';

        if (!key.id) continue;

        const countRecordsModelResponse = await this.recordModel.countAll({
          filter: {
            register_id: registerId,
            key_id: parseInt(key.id),
          },
        });
        if (countRecordsModelResponse > this.config.pagination.maxExportLimit) {
          const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-max-limit-reached', null, {
            recordsCount: countRecordsModelResponse,
            maxExportLimit: this.config.pagination.maxExportLimit,
          });
          return this.responseError(res, errorObject.message, errorObject.code);
        }

        // Get records.
        let recordsModelResponse;
        try {
          recordsModelResponse = await this.recordModel.getAll({
            offset: 0,
            limit: null,
            filter: {
              register_id: registerId,
              key_id: parseInt(key.id),
            },
          });
        } catch (error) {
          const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-records-error', error);
          return this.responseError(res, errorObject.message, errorObject.code);
        }
        let { data: records } = recordsModelResponse || {};
        const { meta: recordsMeta } = recordsModelResponse || {};
        let recordsCount = recordsMeta.count;
        if (!exportAccess.full) {
          try {
            records = projectRecordsForExport(records, key, exportAccess.tokens);
          } catch (error) {
            const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-records-error', error);
            return this.responseError(res, errorObject.message, errorObject.code);
          }
          recordsCount = records.length;
        }
        register.keys.data[index].records = { data: records, count: recordsCount };
      }
    }

    // Check if file should be returned.
    if (file) {
      res.set('Content-Type', 'text/plain');
      res.set('Content-Disposition', `attachment; filename="register-${registerId}.dat"`);
      // register.keys.data[index].records = { data: records, count: recordsMeta.count };

      // Response chunk with register struct.
      const structChunk = `${JSON.stringify(registerWithoutData)}\n`;
      res.write(structChunk);

      // Append records.
      for (let i = 0; i < register.keys.data.length; i++) {
        if (!register.keys.data[i].records) {
          continue;
        }
        for (let j = 0; j < register.keys.data[i].records.data.length; j++) {
          const chunk = `${i}-${j}-${JSON.stringify(register.keys.data[i].records.data[j])}\n`;
          res.write(chunk);
        }
      }
      res.end();
    } else {
      // Response JSON.
      this.responseData(res, register);
    }
  }

  /**
   * Import by ID.
   */
  async import(req: Request, res: Response) {
    // Define params.
    let registerId;
    let { data: importRegister } = matchedData(req, { locations: ['body'] });
    const {
      force,
      rewrite_schema: doRewriteKeysSchema,
      clear_records: doClearOriginalRecords,
      add_data: doImportRecords,
      file,
    } = matchedData(req, { locations: ['query'] });
    const { user } = req.auth;
    const backupInfo = {
      importKeys: {}, // Need for clear records
      originalKeys: {}, // Need for clear records and records import and rewrite schema
      changes: {},
    };

    if (file) {
      // Read from stream.
      let fileContentBuffer;
      let chunks = [];
      req.on('data', (data) => chunks.push(data));
      req.on('end', () => {
        fileContentBuffer = Buffer.concat(chunks);
        chunks = [];
      });
      await Stream.waitEndEvent(req);

      // GC.
      chunks = [];

      // Define file content lines.
      const fileContentParts = fileContentBuffer.toString('utf8').split('\n');

      // Define Register struct from first line.
      const registerStruct = fileContentParts.shift();
      importRegister = JSON.parse(registerStruct);
      let currentRecord = fileContentParts.shift();
      const recordLineTemplate = /(^[0-9]+)-([0-9]+)-(.+$)/;
      while (currentRecord) {
        // Parse line.
        const [keyIndexString, , recordDataString] = currentRecord.match(recordLineTemplate).splice(1);
        const registerIndex = parseInt(keyIndexString);
        // const recordIndex = parseInt(recordIndexString);
        const recordData = JSON.parse(recordDataString);

        // Append register info object.
        if (!importRegister.keys.data[registerIndex].records) {
          importRegister.keys.data[registerIndex].records = { data: [] };
        }
        importRegister.keys.data[registerIndex].records.data.push(recordData);

        // Define next line.
        currentRecord = fileContentParts.shift();
      }
    }

    // Check.
    if (!importRegister) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-empty-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    registerId = importRegister.id ? parseInt(importRegister.id) : false;

    // Update original register (or create if not exists) info and get it.
    importRegister.user = user;
    let originalRegister;
    try {
      let registerModelResponse;
      // Try to find.
      try {
        if (importRegister.id) registerModelResponse = await this.registerModel.findByIdFresh(importRegister.id);
      } catch (error) {
        this.log.save('import-register-try-to-find', { error: error.toString() });
      }

      // Response error if not force on existing register
      if (!force && registerModelResponse) {
        const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-exist');
        return this.responseError(res, errorObject.message, errorObject.code);
      }

      // Create or Update.
      if (!registerModelResponse) {
        // Create new if not found.
        registerModelResponse = await this.registerModel.create({
          ...importRegister,
          meta: {
            ...importRegister.meta,
            ...(req.accessInfo && {
              createdByPerson: { userId: req.accessInfo?.userId, name: req.accessInfo?.userName },
            }),
          },
        });
      } else {
        // Update.
        registerModelResponse = await this.registerModel.update(importRegister.id, {
          ...importRegister,
          meta: {
            ...importRegister.meta,
            ...(req.accessInfo && {
              updatedByPerson: { userId: req.accessInfo?.userId, name: req.accessInfo?.userName },
            }),
          },
        });
      }

      originalRegister = registerModelResponse.data;
    } catch (error) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-update-error', error);
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    // Check necessity.
    if (!this.registerBusiness.needImport(doRewriteKeysSchema, doClearOriginalRecords, doImportRecords)) {
      return this.responseData(res, { isAccepted: true }, undefined, 202);
    }

    // Check existence.
    if (!originalRegister) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-not-found-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    if (!registerId) registerId = parseInt(originalRegister.id);

    // Get original keys.
    let originalKeys;
    try {
      originalKeys = await this.registerBusiness.getExistingRegisterKeys(
        registerId,
        importRegister.keys.data.map(({ id }) => id),
      );
    } catch (error) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-keys-error', error);
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    // Get original records and fill backup (need for records import and clear records).
    if (originalKeys) {
      for (const originalKey of originalKeys) {
        // Get original records.
        let records = [];
        try {
          records = await this.registerBusiness.getExistingRegisterKeyRecords(registerId, parseInt(originalKey.id));
        } catch (error) {
          const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-records-error', error);
          return this.responseError(res, errorObject.message, errorObject.code);
        }

        // Fill backup for originals.
        backupInfo.originalKeys[originalKey.id] = records ? records.map((currentValue) => currentValue.id) : [];
      }
    }

    // Fill backup with import records (need when clear records).
    if (doClearOriginalRecords && importRegister.keys && importRegister.keys.data) {
      for (const importKey of importRegister.keys.data) {
        backupInfo.importKeys[importKey.id] = importKey.records ? importKey.records.data.map((currentValue) => currentValue.id) : [];
      }
    }

    // Data import.
    if (file) {
      // Response first chunk.
      res.set('Content-Type', 'application/json');
      res.set('Transfer-Encoding', 'chunked');
      res.write('{"data":{');
      res.write('"preparing": true,');
      res.write('"processing": true,');
    }
    if ((doRewriteKeysSchema || doImportRecords) && importRegister.keys.data) {
      // Response 202 if file and continue handling.
      const alreadyImportedOrExistedKeys = Object.keys(backupInfo.originalKeys).map((keyId) => parseInt(keyId));
      const importKeysPrepared = importRegister.keys.data || [];
      const maxSwapCount = importKeysPrepared.length;
      let swapCount = 0;

      if (file) {
        res.write('"import": [');
        res.write(`{"registerId": ${registerId}}`);
      }
      while (importKeysPrepared.length) {
        const importKey = importKeysPrepared.shift();
        if (swapCount > maxSwapCount) {
          const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-cycle-keys-parents');
          return this.responseError(res, errorObject.message, errorObject.code);
        }
        if (importKey.parentId && !alreadyImportedOrExistedKeys.includes(parseInt(importKey.parentId))) {
          importKeysPrepared.push(importKey);
          swapCount++;
          continue;
        }

        importKey.registerId = registerId;
        if (file) {
          res.write(`,{"keyId": ${importKey.id}}`);
        }

        // Update existing key or create new key.
        const keyExistInOriginals = importKey.id && backupInfo.originalKeys[importKey.id];
        let keyModelResponse;
        importKey.registerId = registerId;
        importKey.user = user;
        if (keyExistInOriginals) {
          // Update existing key

          // Delete schema from update data if not necessary
          if (!doRewriteKeysSchema) delete importKey.schema;

          try {
            keyModelResponse = await this.keyModel.update(parseInt(importKey.id), {
              ...importKey,
              meta: {
                ...importKey.meta,
                ...(req.accessInfo && {
                  updatedByPerson: { userId: req.accessInfo?.userId, name: req.accessInfo?.userName },
                }),
              },
            });
            backupInfo.changes = this.registerBusiness.changes(backupInfo.changes, 'updated', keyModelResponse.data.id);
          } catch (error) {
            const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-update-key-error', error);
            return this.responseError(res, errorObject.message, errorObject.code);
          }
        } else {
          // Create new key
          try {
            keyModelResponse = await this.keyModel.create({
              ...importKey,
              meta: {
                ...importKey.meta,
                ...(req.accessInfo && {
                  createdByPerson: { userId: req.accessInfo?.userId, name: req.accessInfo?.userName },
                }),
              },
            });
            backupInfo.changes = this.registerBusiness.changes(backupInfo.changes, 'created', keyModelResponse.data.id);
          } catch (error) {
            const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-create-key-error', error);
            return this.responseError(res, errorObject.message, errorObject.code);
          }
        }
        const { data: keyModel } = keyModelResponse || {};

        // Check key existence.
        if (!keyModel) {
          const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-create-or-update-key-error');
          return this.responseError(res, errorObject.message, errorObject.code);
        }

        // Update or add records.
        if (doImportRecords && importKey.records && importKey.records.data) {
          for (const importKeyRecord of importKey.records.data) {
            // Check request data.
            if (importKeyRecord.registerId && registerId !== parseInt(importKeyRecord.registerId)) {
              const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-record-register-id-error');
              return this.responseError(res, errorObject.message, errorObject.code);
            }

            if (importKeyRecord.keyId && parseInt(keyModel.id) !== parseInt(importKeyRecord.keyId)) {
              const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-record-key-id-error');
              return this.responseError(res, errorObject.message, errorObject.code);
            }

            // Update existing key record or create new key record.
            if (importKey.toSearchString.startsWith('(')) {
              try {
                const searchStrings = this.sandbox.evalWithArgs(importKey.toSearchString, [importKeyRecord]);
                if (Array.isArray(searchStrings)) {
                  [importKeyRecord.searchString, importKeyRecord.searchString2, importKeyRecord.searchString3] = searchStrings;
                } else {
                  importKeyRecord.searchString = searchStrings;
                }
              } catch (error) {
                const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-search-string-error', error);
                return this.responseError(res, errorObject.message, errorObject.code);
              }
            }
            const keyRecordExistInOriginals =
              importKeyRecord.id && backupInfo.originalKeys[keyModel.id] && backupInfo.originalKeys[keyModel.id].includes(importKeyRecord.id);

            let recordModelResponse;
            importKeyRecord.registerId = registerId;
            importKeyRecord.keyId = keyModel.id;
            importKeyRecord.user = user;
            if (keyRecordExistInOriginals) {
              // Update existing record
              try {
                recordModelResponse = await this.recordModel.update(importKeyRecord.id, importKeyRecord);
                backupInfo.changes = this.registerBusiness.changes(backupInfo.changes, 'updated', keyModel.id, recordModelResponse.data.id);
              } catch (error) {
                const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-update-record-error', error);
                return this.responseError(res, errorObject.message, errorObject.code);
              }
            } else {
              // Create new record
              try {
                recordModelResponse = await this.recordModel.create(importKeyRecord);
                backupInfo.changes = this.registerBusiness.changes(backupInfo.changes, 'created', keyModel.id, recordModelResponse.data.id);
              } catch (error) {
                const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-create-record-error', error);
                return this.responseError(res, errorObject.message + ' Record id:' + importKeyRecord.id, errorObject.code);
              }
            }
            const { data: recordModel } = recordModelResponse || {};

            // Check.
            if (!recordModel) {
              const errorObject = this.registerBusiness.getErrorAndLogIt('import-register-create-or-update-record-error');
              return this.responseError(res, errorObject.message, errorObject.code);
            }
            if (file) {
              res.write(`,{"recordId": "${recordModel.id}"}`);
            }
          }
        }

        alreadyImportedOrExistedKeys.push(parseInt(importKey.id));
      }
      if (file) {
        res.write('],');
      }
    }

    // Data (records) clearing.
    if (doClearOriginalRecords) {
      // Delete original records except(exclude) import records
      for (const keyId in backupInfo.originalKeys) {
        const importBackupKey = backupInfo.importKeys[keyId] || [];
        const recordsToDeleteIds = backupInfo.originalKeys[keyId].filter((element) => !doImportRecords || !importBackupKey.includes(element));
        for (const recordToDeleteId of recordsToDeleteIds) {
          await this.recordModel.delete(recordToDeleteId, user);
          backupInfo.changes = this.registerBusiness.changes(backupInfo.changes, 'deleted', keyId, recordToDeleteId);
        }
      }
    }

    // Response.
    if (file) {
      res.write('"done": true');
      res.end('}}');
    } else {
      this.responseData(res, { isAccepted: true, changes: backupInfo.changes }, undefined, 202);
    }
  }

  /**
   * Export by ID with stream.
   */
  async streamExport(req: Request, res: Response) {
    const { id: registerId } = matchedData(req, { locations: ['params'] });
    const { with_data: withData, file } = matchedData(req, { locations: ['query'] });

    let registerModelResponse;
    try {
      registerModelResponse = await this.registerModel.findById(registerId);
    } catch {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-find-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }
    const { data: register } = registerModelResponse || {};

    if (!register) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-existence-error');
      return this.responseError(res, errorObject.message, errorObject.code);
    }

    if (file) {
      res.set('Content-Type', 'text/plain');
      res.set('Content-Disposition', `attachment; filename="register-${registerId}.dat"`);
    }

    let keysModelResponse;
    try {
      keysModelResponse = await this.keyModel.getAll({
        offset: 0,
        limit: null,
        filter: {
          register_id: registerId,
        },
      });
    } catch (error) {
      const errorObject = this.registerBusiness.getErrorAndLogIt('export-register-keys-error', error);
      return this.responseError(res, errorObject.message, errorObject.code);
    }
    let { data: registerKeysData } = keysModelResponse || {};
    const { meta: registerKeysMeta } = keysModelResponse || {};
    let registerKeysCount = registerKeysMeta.count;

    // Export rights: trusted callers get the full dump, everyone else projected output.
    let exportAccess: ExportAccess;
    try {
      exportAccess = resolveExportAccess(req, this.config);
    } catch (error) {
      this.log.save('export-access-config-error', { error: error?.message });
      return this.responseError(res, 'Server access configuration is invalid.', 500);
    }
    if (withData && !exportAccess.full) {
      registerKeysData = this.filterExportableKeys(registerKeysData);
      registerKeysCount = registerKeysData.length;
    }

    // Backward compatibility: remove after implementation on bpmn-admin.
    registerKeysData.forEach((item) => (item.lock = item.accessMode === 'read_only'));

    register.keys = { data: registerKeysData, count: registerKeysCount };

    // Waits while the client is behind. Tells whether it is still there.
    const send = async (chunk: string): Promise<boolean> => {
      if (!res.destroyed) await writeAndWait(res, chunk);
      return !res.destroyed;
    };

    // The status is sent: a failure can only be shown by closing the connection without the end mark.
    try {
      if (!(await send(JSON.stringify(register) + REGISTER_SEPARATOR))) return;

      let recordsCount = 0;
      for (const key of withData ? register.keys.data : []) {
        const { id = undefined } = key;
        if (!id) continue;

        for await (const page of this.recordModel.iteratePages({ registerId: Number(registerId), keyId: parseInt(id) })) {
          const exportRecords = exportAccess.full ? page : projectRecordsForExport(page, key, exportAccess.tokens);
          for (const record of exportRecords) {
            if (!(await send(RECORD_SEPARATOR + JSON.stringify(record)))) return;
            recordsCount++;
          }
          // Also reached when nothing of the page is visible: the next page is not read for a client that has left.
          if (res.destroyed) return;
        }
        if (res.destroyed) return;
      }
      res.end(formatEndMark(recordsCount, !exportAccess.full));
    } catch (error) {
      this.log.save('export-register-records-error', { error: error?.message });
      res.destroy();
    }
  }

  /**
   * Import with stream .
   */
  async streamImport(req: Request, res: Response) {
    const { clear_records: clearRecords } = matchedData(req, { locations: ['query'] });
    const { user } = req.auth;

    let upload: ImportUpload | undefined;
    try {
      upload = await receiveImportUpload(req, { maxBytes: parseUploadLimit(this.config.server.maxBulkBodySize) });
      const options = { clearRecords: !!clearRecords, user, accessInfo: req.accessInfo };
      this.responseData(res, await this.registerStreamImportBusiness.import(upload, options));
    } catch (error) {
      const status = error.httpStatusCode ?? 500;
      // The rest of an unread body would hold up the next request of the connection.
      if (status === 413 || !req.complete) res.set('Connection', 'close');
      this.responseError(res, error, status);
    } finally {
      await upload?.close().catch((error: Error) => this.log.save('stream-import-upload-close-error', { error: error.message }));
    }
  }

  /**
   * Create.
   */
  async create(req: Request, res: Response) {
    // Define params.
    const { name, description, parentId, meta } = matchedData(req, { locations: ['body'] });
    const { user } = req.auth;

    // Get registers.
    let registerModelResponse;
    try {
      registerModelResponse = await this.registerModel.create({ name, description, parentId, meta, user });
    } catch (error) {
      this.log.save('create-register-error', { error: error && error.message });
      return this.responseError(res, 'Create register error.', 400);
    }
    const { data: register } = registerModelResponse || {};

    // Check.
    if (!register) return this.responseError(res, 'Can not create.', 500);

    // Response.
    this.responseData(res, register);
  }

  /**
   * Update.
   */
  async update(req: Request, res: Response) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });
    const { name, description, parentId, meta } = matchedData(req, { locations: ['body'] });
    const { user } = req.auth;

    // Get registers.
    let registerModelResponse;
    try {
      registerModelResponse = await this.registerModel.update(id, {
        name,
        description,
        parentId,
        meta,
        user,
      });
    } catch (error) {
      this.log.save('update-register-error', { error: error && error.message });
    }
    const { data: register } = registerModelResponse || {};

    // Check.
    if (!register) return this.responseError(res, 'Can not update.', 500);

    // Response.
    this.responseData(res, register);
  }

  /**
   * Delete.
   */
  async delete(req: Request, res: Response) {
    // Define params.
    const { id } = matchedData(req, { locations: ['params'] });

    // Delete register.
    let deletedRowsCountModelResponse;
    try {
      deletedRowsCountModelResponse = await this.registerModel.delete(id);
    } catch (error) {
      this.log.save('delete-register-error', { error: error?.message });
      if (error?.message?.indexOf(DB_ERROR_KEYS_EXIST) > -1) {
        return this.responseError(res, 'Can not delete. You should delete keys in register.', 500);
      }
      return this.responseError(res, 'Can not delete. ', 500);
    }

    // Check.
    const { data: deletedRowsCount } = deletedRowsCountModelResponse || {};
    if (typeof deletedRowsCount === 'undefined' || deletedRowsCount === 0) {
      return this.responseError(res, 'Not deleted.', 500);
    }

    // Response.
    this.responseData(res, { deletedRowsCount });
  }
}
