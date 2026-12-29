import { types } from 'node:util';

import { Sandbox } from '@liquio/back-core';

import KeyModel from '../models/key';
import RecordModel from '../models/record';
import RegisterModel from '../models/register';
import type { ImportUpload } from '../lib/import_upload';
import { PublicError } from '../lib/public_error';
import { RegisterStreamFormatError, readRegisterStream } from '../lib/register_stream_format';
import Business from './business';

const KEY_MESSAGES = {
  otherRegister: 'Key belongs to another register.',
  encryption: 'Can not change encryption status for a key with existing records.',
  save: 'Can not create or update key.',
};

const RECORD_MESSAGES = {
  keyNotImported: 'Key was not imported.',
  otherOwner: 'Record belongs to another key or register.',
  save: 'Can not create or update record.',
  delete: 'Can not delete record.',
};

interface ImportedIds {
  registers: number[];
  keys: number[];
  records: string[];
}

interface FailedRecord {
  id: string | null;
  keyId: number;
  operation: 'save' | 'delete';
  message: string;
}

export interface StreamImportResult {
  created: ImportedIds;
  updated: ImportedIds;
  deleted: ImportedIds;
  failed: {
    keys: { id: number; message: string }[];
    records: FailedRecord[];
  };
  clearRecordsSkipped: boolean;
}

export class StreamImportRegisterError extends PublicError {
  readonly httpStatusCode = 400;

  constructor() {
    super('Can not create or update register.');
    this.name = 'StreamImportRegisterError';
  }
}

type RegisterInput = Parameters<RegisterModel['create']>[0];
type KeyInput = Parameters<KeyModel['create']>[0];
type RecordInput = Parameters<RecordModel['create']>[0];

interface AccessInfo {
  userId?: string;
  userName?: string;
  assertedBy?: string;
}

/** Who the written records are attributed to: always the caller of the request, never the file. */
interface Identity {
  person?: { id?: string; name?: string };
  /** The caller as `meta` of a register or key stores it. */
  author?: { userId?: string; name?: string };
  historyMeta: { accessInfo: AccessInfo };
}

interface FileKey {
  id?: number;
  parentId?: number;
  input: KeyInput;
}

interface ImportFile {
  register: RegisterInput;
  keys: FileKey[];
  recordsCount: number;
  isReduced: boolean;
}

interface SavedKey {
  id: number;
  isEncrypted: boolean;
  toSearchString?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `meta` of a register or key to store. Its authors come from the request and the database row, never from the file.
 * `row` is the existing row, absent on creation.
 */
function withAuthors<T>(meta: T, row: { meta?: unknown } | undefined | null, author: Identity['author']): T {
  const storedMeta = isObject(row?.meta) ? row.meta : undefined;
  // A file without `meta` keeps the stored one: the update replaces the whole column.
  const base: unknown = meta === undefined ? row?.meta : meta;
  const authors = Object.entries({
    createdByPerson: row ? storedMeta?.createdByPerson : author,
    updatedByPerson: row ? author : undefined,
  }).filter(([, person]) => person !== undefined);

  if (!isObject(base) && !authors.length) return base as T;
  const restored = Object.entries(isObject(base) ? base : {}).filter(([name]) => name !== 'createdByPerson' && name !== 'updatedByPerson');
  return Object.fromEntries([...restored, ...authors]) as T;
}

/** What may be logged about an error: its texts can quote record data. */
function describeError(error: unknown): { error?: string; code?: string } {
  // Errors of the sandbox come from another realm and fail `instanceof`.
  if (!(error instanceof Error) && !types.isNativeError(error)) return {};
  const { original } = error as Error & { original?: { code?: unknown } };
  const code = original?.code;
  // Only an SQLSTATE: other codes are not from the database.
  return { error: error.name, ...(typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? { code } : {}) };
}

function readId(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  const id = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isInteger(id) || id <= 0) throw new RegisterStreamFormatError(`${name} is not a valid ID`);
  return id;
}

/** Puts parents before their children. A parent that is not in the file is left to the database. */
function sortByParent(keys: FileKey[]): FileKey[] {
  const byId = new Map(keys.filter(({ id }) => id !== undefined).map((key) => [key.id, key]));
  const sorted = new Set<FileKey>();

  for (const key of keys) {
    const chain = new Set<FileKey>();
    for (let current: FileKey | undefined = key; current && !sorted.has(current); current = byId.get(current.parentId)) {
      if (chain.has(current)) throw new RegisterStreamFormatError('key parents are cyclic');
      chain.add(current);
    }
    for (const item of [...chain].reverse()) sorted.add(item);
  }

  return [...sorted];
}

export class RegisterStreamImportBusiness extends Business {
  static singleton: RegisterStreamImportBusiness;

  private registerModel: RegisterModel;
  private keyModel: KeyModel;
  private recordModel: RecordModel;
  private sandbox: Sandbox;

  constructor(config: object) {
    if (!RegisterStreamImportBusiness.singleton) {
      super(config);
      this.registerModel = RegisterModel.getInstance();
      this.keyModel = KeyModel.getInstance();
      this.recordModel = RecordModel.getInstance();
      this.sandbox = Sandbox.getInstance();
      RegisterStreamImportBusiness.singleton = this;
    }
    return RegisterStreamImportBusiness.singleton;
  }

  /**
   * Throws an error with httpStatusCode when nothing was saved. Failures of single keys and records are in the result. Does not close `upload`.
   * `accessInfo` is `req.accessInfo`: set by the auth controller for trusted callers only, `assertedBy` included.
   */
  async import(
    upload: ImportUpload,
    { clearRecords, user, accessInfo }: { clearRecords: boolean; user: string; accessInfo?: AccessInfo },
  ): Promise<StreamImportResult> {
    const identity: Identity = {
      person: accessInfo && { id: accessInfo.userId, name: accessInfo.userName },
      author: accessInfo && { userId: accessInfo.userId, name: accessInfo.userName },
      historyMeta: { accessInfo: accessInfo ?? {} },
    };
    const file = await this.checkFile(upload);
    const result: StreamImportResult = {
      created: { registers: [], keys: [], records: [] },
      updated: { registers: [], keys: [], records: [] },
      deleted: { registers: [], keys: [], records: [] },
      failed: { keys: [], records: [] },
      clearRecordsSkipped: false,
    };

    const registerId = await this.saveRegister(file.register, user, identity, result);
    const keys = await this.saveKeys(file.keys, registerId, user, identity, result);
    await this.saveRecords(upload, keys, registerId, user, identity, result);

    if (clearRecords) {
      // A reduced file lacks what its exporter could not see. A file without records may be a structure-only export; after a failure the database may hold what the file has not restored.
      result.clearRecordsSkipped = file.isReduced || !file.recordsCount || result.failed.keys.length > 0 || result.failed.records.length > 0;
      if (!result.clearRecordsSkipped) await this.deleteOtherRecords(keys, user, identity, result);
    }

    return result;
  }

  /** Reads the whole file, so that a damaged or self-contradicting one is refused before anything is written. */
  private async checkFile(upload: ImportUpload): Promise<ImportFile> {
    let register: ImportFile['register'];
    let registerId: number | undefined;
    let keys: FileKey[] = [];
    const keyIds = new Set<number>();
    let recordsCount = 0;
    let isReduced = false;

    const checkRegisterId = (value: unknown, name: string) => {
      const id = readId(value, `the register ID of ${name}`);
      if (registerId !== undefined && id !== undefined && id !== registerId) {
        throw new RegisterStreamFormatError(`${name} belongs to another register`);
      }
    };

    for await (const item of readRegisterStream(upload.read())) {
      if (item.type === 'record') {
        recordsCount++;
        const name = `record ${item.position}`;
        checkRegisterId(item.value.registerId, name);
        if (!keyIds.has(readId(item.value.keyId, `the key ID of ${name}`))) {
          throw new RegisterStreamFormatError(`the key of ${name} is not in the file`);
        }
        continue;
      }

      if (item.type === 'reduced') {
        isReduced = true;
        continue;
      }

      const { keys: fileKeys, id, name, description, parentId, meta } = item.value;
      registerId = readId(id, 'the register ID');
      // The values come from parsed JSON; the database validates them.
      register = { id: registerId, name, description, parentId, meta } as RegisterInput;

      const data = isObject(fileKeys) ? fileKeys.data : undefined;
      if (!Array.isArray(data)) throw new RegisterStreamFormatError('keys.data is missing');
      keys = data.map((key: unknown) => {
        if (!isObject(key)) throw new RegisterStreamFormatError('a key is not a JSON object');
        checkRegisterId(key.registerId, 'a key');
        const keyId = readId(key.id, 'a key ID');
        if (keyIds.has(keyId)) throw new RegisterStreamFormatError('two keys have the same ID');
        if (keyId !== undefined) keyIds.add(keyId);
        const parent = readId(key.parentId, 'a parent key ID');
        return { id: keyId, parentId: parent, input: this.readKey(key) };
      });
      keys = sortByParent(keys);
    }

    return { register, keys, recordsCount, isReduced };
  }

  private readKey(key: Record<string, unknown>): KeyInput {
    const { name, description, schema, parentId, meta, toSearchString, toExport, lock, accessMode, isEncrypted } = key;
    return {
      name,
      description,
      schema,
      parentId,
      meta,
      // Every object inherits a `toString` function: only the file's own value counts.
      toString: new Map(Object.entries(key)).get('toString'),
      toSearchString,
      toExport,
      lock,
      accessMode,
      isEncrypted: typeof isEncrypted === 'boolean' ? isEncrypted : undefined,
    } as KeyInput; // Parsed JSON; the database validates the values.
  }

  private async saveRegister(register: RegisterInput, user: string, { author }: Identity, result: StreamImportResult): Promise<number> {
    const { id } = register;
    try {
      const existing = id === undefined ? undefined : await this.registerModel.findByIdFresh(id);
      const values = { ...register, meta: withAuthors(register.meta, existing?.data, author), user };
      if (existing) {
        await this.registerModel.update(id, values);
        result.updated.registers.push(id);
        return id;
      }
      const { data } = await this.registerModel.create(values);
      const createdId = Number(data.id);
      result.created.registers.push(createdId);
      return createdId;
    } catch (error) {
      this.log.save('stream-import-register-error', { registerId: id, ...describeError(error) });
      throw new StreamImportRegisterError();
    }
  }

  /** Returns the saved keys by their ID. */
  private async saveKeys(
    keys: FileKey[],
    registerId: number,
    user: string,
    { author }: Identity,
    result: StreamImportResult,
  ): Promise<Map<number, SavedKey>> {
    const saved = new Map<number, SavedKey>();

    for (const { id, input } of keys) {
      const fail = (message: string) => result.failed.keys.push({ id: id ?? 0, message });
      try {
        // Not `findById`: it is cached, and the checks below protect existing data.
        const existing = id === undefined ? null : await this.keyModel.model.findByPk(id);
        if (existing && existing.register_id !== registerId) {
          fail(KEY_MESSAGES.otherRegister);
          continue;
        }
        const isEncryptionChanged = existing && input.isEncrypted !== undefined && input.isEncrypted !== existing.is_encrypted;
        if (isEncryptionChanged && (await this.recordModel.countAll({ filter: { key_id: id } }))) {
          fail(KEY_MESSAGES.encryption);
          continue;
        }

        const values = { ...input, meta: withAuthors(input.meta, existing, author), registerId, user };
        const { data } = existing ? await this.keyModel.update(id, values) : await this.keyModel.create({ ...values, id });
        const savedId = Number(data.id);
        (existing ? result.updated : result.created).keys.push(savedId);
        saved.set(savedId, { id: savedId, isEncrypted: !!data.isEncrypted, toSearchString: data.toSearchString });
      } catch (error) {
        this.log.save('stream-import-key-error', { keyId: id, ...describeError(error) });
        fail(KEY_MESSAGES.save);
      }
    }

    return saved;
  }

  private async saveRecords(
    upload: ImportUpload,
    keys: Map<number, SavedKey>,
    registerId: number,
    user: string,
    { person, historyMeta }: Identity,
    result: StreamImportResult,
  ): Promise<void> {
    for await (const item of readRegisterStream(upload.read())) {
      if (item.type !== 'record') continue;

      const record = item.value as RecordInput; // Parsed JSON; the database validates the values.
      const id = record.id === undefined || record.id === null ? undefined : String(record.id);
      const keyId = Number(record.keyId);
      const fail = (message: string) => result.failed.records.push({ id: id ?? null, keyId, operation: 'save', message });

      const key = keys.get(keyId);
      if (!key) {
        fail(RECORD_MESSAGES.keyNotImported);
        continue;
      }

      try {
        // Not `findById`: it throws for a missing record as it does for a database error.
        const existing = id === undefined ? null : await this.recordModel.model.findByPk(id, { attributes: ['id', 'register_id', 'key_id'] });
        if (existing && (existing.register_id !== registerId || existing.key_id !== keyId)) {
          fail(RECORD_MESSAGES.otherOwner);
          continue;
        }

        const { data, meta, allowTokens, signature } = record;
        const values: RecordInput = {
          registerId,
          keyId,
          data,
          meta,
          allowTokens,
          signature,
          ...this.calculateSearchStrings(key, data, id),
          person,
          isEncrypted: key.isEncrypted,
          user,
        };
        // The model puts `person` and `historyMeta` over those of the file's `meta`.
        const saved = existing
          ? await this.recordModel.update(id, values, true, historyMeta)
          : await this.recordModel.create({ ...values, id }, true, historyMeta);
        (existing ? result.updated : result.created).records.push(saved.data.id);
      } catch (error) {
        this.log.save('stream-import-record-error', { recordId: id, keyId, ...describeError(error) });
        fail(RECORD_MESSAGES.save);
      }
    }
  }

  private calculateSearchStrings(key: SavedKey, data: RecordInput['data'], recordId?: string) {
    let values: unknown[] = [];
    try {
      if (key.toSearchString) {
        const calculated: unknown = this.sandbox.evalWithArgs(key.toSearchString, [{ data }]);
        values = Array.isArray(calculated) ? calculated : [calculated];
      }
    } catch (error) {
      this.log.save('stream-import-search-string-error', { recordId, keyId: key.id, ...describeError(error) });
    }
    // `null`, not `undefined`: the model keeps the stored value of an `undefined` field.
    const [searchString, searchString2, searchString3] = [0, 1, 2].map((index) => (values[index] ?? null) as string | null);
    return { searchString, searchString2, searchString3 };
  }

  private async deleteOtherRecords(
    keys: Map<number, SavedKey>,
    user: string,
    { person, historyMeta }: Identity,
    result: StreamImportResult,
  ): Promise<void> {
    const imported = new Set([...result.created.records, ...result.updated.records]);

    for (const keyId of keys.keys()) {
      const fail = (id: string | null, error: unknown) => {
        this.log.save('stream-import-delete-error', { recordId: id, keyId, ...describeError(error) });
        result.failed.records.push({ id, keyId, operation: 'delete', message: RECORD_MESSAGES.delete });
      };

      let ids: string[];
      try {
        const { data } = await this.recordModel.getByKeyId(keyId, false, { attributes: ['id'] });
        ids = data.map(({ id }) => id);
      } catch (error) {
        fail(null, error);
        continue;
      }

      for (const id of ids) {
        if (imported.has(id)) continue;
        try {
          await this.recordModel.delete(id, user, person, historyMeta);
          result.deleted.records.push(id);
        } catch (error) {
          fail(id, error);
        }
      }
    }
  }
}
