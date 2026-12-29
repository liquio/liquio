import objectPath from 'object-path';
import Sequelize, { FindAndCountOptions } from 'sequelize';

import Model from './model';
import RecordEntity from '../entities/record';
import deepFind from '../lib/deepFind';
import HistoryModel from './history';
import { BasicFilter, ModelListResponse, ModelListWithMetaResponse, ModelItemResponse, ModelUpdateResponse } from '../lib/interfaces';
import { getAfterhandler, getEncryption } from '../lib/context';

const SORTABLE_COLUMNS = [
  'id',
  'register_id',
  'key_id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  'search_string',
  'search_string_2',
  'search_string_3',
];
const SORT_JSON_ROOT = 'data';
const SORT_PATH_SEGMENT_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_SORT_ENTRIES = 20;
const ENCRYPTED_FIELD_NAME = '$encrypted';
const JOIN_FIELD_REGEX = /^[a-zA-Z0-9_-]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Patched record data failed the key JSON schema. */
export class PatchValidationError extends Error {
  constructor(public readonly validatorErrors: any[]) {
    super('JSON schema validation error.');
  }
}

/** The `sort` parameter has an unknown column, an invalid path or an invalid shape. */
export class InvalidSortError extends Error {
  constructor(public readonly field?: string) {
    super('Invalid sort parameter.');
  }
}

/**
 * Record model.
 */
export default class RecordModel extends Model {
  private static singleton: RecordModel;
  public historyModel: HistoryModel;

  /**
   * Constructor.
   * @param {object} config Config.
   * @param {object} options Options.
   */
  constructor(config: any, options: any) {
    if (!RecordModel.singleton) {
      super(config, options);

      this.model = this.db.define(
        'record',
        {
          id: {
            allowNull: false,
            primaryKey: true,
            type: Sequelize.UUID,
            defaultValue: Sequelize.UUIDV1,
          },
          register_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'registers', key: 'id' },
          },
          key_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'keys', key: 'id' },
          },
          data: {
            allowNull: false,
            type: Sequelize.JSONB,
            defaultValue: {},
            get() {
              const rawData = this.getDataValue('data');
              if (rawData && rawData[ENCRYPTED_FIELD_NAME]) {
                try {
                  return JSON.parse(getEncryption().decrypt(rawData[ENCRYPTED_FIELD_NAME]));
                } catch {
                  return rawData;
                }
              } else {
                return rawData;
              }
            },
          },
          meta: {
            allowNull: false,
            type: Sequelize.JSON,
            defaultValue: {},
          },
          allow_tokens: {
            allowNull: false,
            type: Sequelize.ARRAY(Sequelize.STRING),
            defaultValue: [],
          },
          search_string: {
            type: Sequelize.STRING,
          },
          search_string_2: {
            type: Sequelize.STRING,
          },
          search_string_3: {
            type: Sequelize.STRING,
          },
          signature: {
            allowNull: true,
            type: Sequelize.TEXT,
          },
          is_encrypted: {
            allowNull: false,
            type: Sequelize.BOOLEAN,
            defaultValue: false,
          },
          created_by: {
            allowNull: false,
            type: Sequelize.STRING,
          },
          updated_by: {
            allowNull: false,
            type: Sequelize.STRING,
          },
        },
        {
          tableName: 'records',
          underscored: true,
          createdAt: 'created_at',
          updatedAt: 'updated_at',
          hooks: {
            beforeSave: (record: any) => {
              if (record.is_encrypted && record.data && !record.data[ENCRYPTED_FIELD_NAME]) {
                // Let encryption error fail saving: otherwise record of encrypted key is stored as plain text
                // (e.g. when encryption key is not configured).
                const encryptedData = getEncryption().encrypt(JSON.stringify(record.data));
                record.data = { [ENCRYPTED_FIELD_NAME]: encryptedData };
              }
            },
          },
        },
      );
      RecordModel.singleton = this;
    }

    return RecordModel.singleton;
  }

  static getInstance(): RecordModel | undefined {
    return RecordModel.singleton;
  }

  // Get all records.
  async getAll(
    options: BasicFilter & { changedFrom?: string; changedTo?: string; stableOrder?: boolean } = {},
  ): Promise<ModelListWithMetaResponse<RecordEntity>> {
    // Handle options.
    const { filter = {}, offset, limit, sort = {}, joinBy, changedFrom, changedTo, stableOrder } = { offset: 0, limit: 2, ...options } as any;
    if (typeof filter.allow_tokens !== 'undefined') {
      if (filter.filters_type === 'or') {
        // OR filters type.
        filter[Sequelize.Op.and] = [
          {
            [Sequelize.Op.or]: [{ allow_tokens: { [Sequelize.Op.overlap]: [filter.allow_tokens] } }, { allow_tokens: [] }],
          },
        ];
      } else {
        // AND filters type (default).
        filter[Sequelize.Op.or] = [{ allow_tokens: { [Sequelize.Op.overlap]: [filter.allow_tokens] } }, { allow_tokens: [] }];
      }
      delete filter.allow_tokens;
    }
    if (filter.filters_type === 'or') {
      // Handle OR filetrs.
      if (!filter[Sequelize.Op.and]) {
        filter[Sequelize.Op.and] = [];
      }
      if (filter.data_like) {
        filter[Sequelize.Op.and].push({ data: filter.data_like });
        delete filter.data_like;
      }
      filter[Sequelize.Op.and].push({ [Sequelize.Op.or]: [] });
      const lastAndFilterItem = filter[Sequelize.Op.and][filter[Sequelize.Op.and].length - 1][Sequelize.Op.or];
      for (const filterDataIndex in filter.data) {
        const filterDataValues = filter.data[filterDataIndex];
        for (const filterDataValue of filterDataValues) {
          lastAndFilterItem.push({ data: { [filterDataIndex]: filterDataValue } });
        }
        delete filter.data[filterDataIndex];
      }
      delete filter.filters_type;
    }
    if (filter.data_like) {
      filter.data = { ...filter.data, ...filter.data_like };
      delete filter.data_like;
    }

    deepFind(
      filter.data,
      Array.isArray as any,
      ((value, path) => {
        objectPath.set(filter.data, path, { [Sequelize.Op.or]: value });
      }) as any,
    );

    deepFind(
      filter.data,
      ((value) => value === 'null') as any,
      ((value, path) => {
        objectPath.set(filter.data, path, null);
      }) as any,
    );

    let attributes, replacements, order;
    if (changedFrom || changedTo) {
      const subquery = Sequelize.literal(`(
        SELECT MAX(created_at) AS last_changed_at
        FROM history
        WHERE record_id = "record".id AND created_at BETWEEN :changedFrom AND :changedTo
        GROUP BY record_id
      )`);
      filter[Sequelize.Op.and] = filter[Sequelize.Op.and] || [];
      filter[Sequelize.Op.and].push(Sequelize.where(subquery, { [Sequelize.Op.ne]: null }));
      attributes = { include: [[subquery, 'last_changed_at']] };
      replacements = { changedFrom: changedFrom ?? new Date(), changedTo: changedTo ?? new Date() };
      order = [['last_changed_at', 'asc']];
    }

    // `stableOrder` adds the id tiebreaker for large pages too, so offset paging over a sort with ties is deterministic.
    const additionalOrder = (limit <= 100 || stableOrder) && sort !== 'null' ? [['id', 'asc']] : [];
    order = order ?? [...(await this.getSortEntriesAsArray(sort)), ...additionalOrder];

    const queryOptions: FindAndCountOptions = { order, where: filter, offset, limit, attributes, replacements };

    // DB query.
    const { count, rows: recordsRaw } = await this.model.findAndCountAll(queryOptions);
    const recordsEntities = recordsRaw.map((recordRaw) => new RecordEntity(recordRaw));

    if (joinBy) {
      // Batched read of linked records (no raw SQL): the main page keeps all Sequelize filters, incl. allow_tokens.
      if (!JOIN_FIELD_REGEX.test(joinBy)) throw new Error('Invalid join field.');
      const joinedIds = [
        ...new Set(recordsEntities.map((entity) => (entity.data as any)?.[joinBy]).filter((v) => typeof v === 'string' && UUID_REGEX.test(v))),
      ];
      const joinedRows = joinedIds.length ? await this.model.findAll({ where: { id: { [Sequelize.Op.in]: joinedIds } } }) : [];
      const joinedById = new Map<string, any>(joinedRows.map((row: any) => [row.id, row]));
      for (const entity of recordsEntities) {
        const joinedRow = joinedById.get((entity.data as any)?.[joinBy]);
        (entity as any).joined = joinedRow ? new RecordEntity(joinedRow) : null;
      }
      // The count keeps the string type that the former raw SQL count returned.
      return { data: recordsEntities, meta: { count: String(count) as any, offset, limit } };
    }

    return { data: recordsEntities, meta: { count, offset, limit } };
  }

  // Search records.
  async search(
    keyId: string,
    searchKey: string,
    textList: string[],
    limit = 10,
    offset = 0,
    allowTokens?: string[],
  ): Promise<ModelListWithMetaResponse<RecordEntity>> {
    // Prepare DB query.
    const order = [[searchKey, 'asc']];
    const likeOperator = searchKey === 'search_string' ? Sequelize.Op.like : Sequelize.Op.iLike;
    const where: any = {
      key_id: keyId,
      [Sequelize.Op.and]: textList.map((v) => ({ [searchKey]: { [likeOperator]: `%${v}%` } })),
    };
    // Row-level security: when tokens are given, count and paging only see public rows or rows sharing a token.
    if (allowTokens) {
      where[Sequelize.Op.or] = [{ allow_tokens: [] }, { allow_tokens: { [Sequelize.Op.overlap]: allowTokens } }];
    }
    const queryOptions = { order, where, limit, offset };

    // DB query.
    const { count, rows: recordsRaw } = await this.model.findAndCountAll(queryOptions);
    const recordsEntities = recordsRaw.map((recordRaw) => new RecordEntity(recordRaw));

    return { data: recordsEntities, meta: { count, offset, limit } };
  }

  // Count all records.
  async countAll(options: BasicFilter = {}): Promise<number> {
    // Handle options.
    const { filter } = { filter: {}, ...options } as any;
    if (typeof filter.allow_tokens !== 'undefined') {
      filter[Sequelize.Op.or] = [{ allow_tokens: { [Sequelize.Op.overlap]: [filter.allow_tokens] } }, { allow_tokens: [] }];
      delete filter.allow_tokens;
    }
    const queryOptions = { where: filter };

    // DB query.
    const result = await this.model.count(queryOptions);

    // Return.
    return result;
  }

  // Find a record by ID.
  async findById(id: string): Promise<ModelItemResponse<RecordEntity>> {
    // DB query.
    const recordRaw = await this.model.findByPk(id);
    const recordEntity = new RecordEntity(recordRaw);

    return { data: recordEntity };
  }

  // Count records by JSON fields.
  async countByJsonFields(keyId: number, filters: any[], recordIdToRemove?: string): Promise<number> {
    // DB query.
    const where: any = {
      key_id: keyId,
      data: {
        [Sequelize.Op.or]: filters,
      },
    };
    if (recordIdToRemove) where.id = { [Sequelize.Op.ne]: recordIdToRemove };
    const count = await this.model.count({ where });

    // Return.
    return count;
  }

  // Find records by a key ID.
  async getByKeyId(keyId: number, withSearchStrings = false, queryOptions = {}): Promise<ModelListResponse<RecordEntity>> {
    // DB query.
    const recordsRaw = await this.model.findAll({
      ...queryOptions,
      where: { key_id: keyId },
    });
    const recordEntities = recordsRaw.map((recordRaw: any) => new RecordEntity(recordRaw, withSearchStrings));

    return { data: recordEntities };
  }

  /**
   * Yields the key's records in pages of at most `pageSize`, ordered by creation time, then ID.
   * A page is read from the database only when the consumer asks for it; no connection or transaction is held in between.
   * Never yields an empty page. Database errors are thrown to the consumer.
   */
  async *iteratePages({ registerId, keyId }: { registerId: number; keyId: number }, pageSize = 500): AsyncGenerator<RecordEntity[]> {
    // The position is the last record read. Its creation time stays text: `Date` would drop the microseconds.
    // The plain `created_at >=` condition is what lets an index bound the scan.
    let position: { createdAt: string; id: string } | undefined;
    for (;;) {
      const rows = await this.model.findAll({
        attributes: { include: [[Sequelize.literal('CAST("record"."created_at" AS text)'), 'created_at_text']] },
        where: {
          register_id: registerId,
          key_id: keyId,
          ...(position && {
            [Sequelize.Op.and]: [
              Sequelize.literal('"record"."created_at" >= :createdAt AND ("record"."created_at" > :createdAt OR "record"."id" > :id)'),
            ],
          }),
        },
        replacements: position,
        order: [
          ['created_at', 'asc'],
          ['id', 'asc'],
        ],
        limit: pageSize,
      });
      if (!rows.length) return;
      const lastRow = rows[rows.length - 1];
      position = { createdAt: lastRow.getDataValue('created_at_text'), id: lastRow.id };
      yield rows.map((row) => new RecordEntity(row));
      if (rows.length < pageSize) return;
    }
  }

  // Get paginated records by key ID.
  async getByKeyIdWithPagination(keyId: number, offset = 0, limit = 100): Promise<ModelListResponse<RecordEntity>> {
    // DB query.
    const recordsRaw = await this.model.findAll({
      where: { key_id: keyId },
      order: [
        ['created_at', 'asc'],
        ['id', 'asc'],
      ],
      offset,
      limit,
    });
    const recordEntities = recordsRaw.map((recordRaw) => new RecordEntity(recordRaw));

    return { data: recordEntities };
  }

  // Create a record.
  async create(
    {
      id,
      registerId,
      keyId,
      data,
      meta,
      user,
      allowTokens,
      searchString,
      searchString2,
      searchString3,
      person,
      signature,
      isEncrypted,
    }: Partial<RecordCreateRaw>,
    _addToHistory = true,
    historyMeta?: any,
  ): Promise<ModelItemResponse<RecordEntity>> {
    // Prepare RAW.
    const recordToCreateRaw: any = {
      register_id: registerId,
      key_id: keyId,
      data: data,
      meta: { ...(meta || {}), user, person, historyMeta },
      allow_tokens: allowTokens,
      search_string: this.normalizeSearchString(searchString),
      search_string_2: this.normalizeSearchString(searchString2),
      search_string_3: this.normalizeSearchString(searchString3),
      created_by: user,
      updated_by: user,
      signature: signature,
      is_encrypted: isEncrypted,
    };

    if (id) recordToCreateRaw.id = id;

    await getAfterhandler().validateRecord(recordToCreateRaw, 'create');

    // DB query.
    const createdRecordRaw = await this.model.create(recordToCreateRaw);
    const createdRecordEntity = new RecordEntity(createdRecordRaw);

    // Create afterhandlers.
    await this.historyModel.createAfterhandlers(createdRecordEntity.id, user, keyId);

    return { data: createdRecordEntity };
  }

  // Bulk create records.
  async bulkCreate(records: RecordCreateRaw[], isReturnCreatedRecords = false, isDisableHooks = false): Promise<number | RecordEntity[]> {
    // Prepare RAW.
    const recordsToCreateRaw = records.map((record) => {
      const { id, registerId, keyId, data, meta, user, allowTokens, searchString, searchString2, searchString3, isEncrypted } = record;

      const recordToCreateRaw: any = {
        register_id: registerId,
        key_id: keyId,
        data: data,
        meta: meta,
        allow_tokens: allowTokens,
        search_string: this.normalizeSearchString(searchString),
        search_string_2: this.normalizeSearchString(searchString2),
        search_string_3: this.normalizeSearchString(searchString3),
        created_by: user,
        updated_by: user,
        is_encrypted: isEncrypted,
      };

      if (id) recordToCreateRaw.id = id;
      return recordToCreateRaw;
    });

    // DB query.
    // Hooks perform encryption, so they can be skipped only when no record is encrypted.
    const hasEncryptedRecords = recordsToCreateRaw.some((record) => record.is_encrypted);
    const bulkCreateRecords = await this.model.bulkCreate(recordsToCreateRaw, { individualHooks: hasEncryptedRecords || !isDisableHooks });
    const bulkCreateRecordsCount = (Array.isArray(bulkCreateRecords) && bulkCreateRecords.length) || 0;

    // Return records count.
    return isReturnCreatedRecords ? bulkCreateRecords.map((recordRaw) => new RecordEntity(recordRaw)) : bulkCreateRecordsCount;
  }

  /**
   * Row-token condition for writes. Rows that are public (`allow_tokens = []`) or share a token with the caller match.
   * Empty condition when `allowTokens` is not given, so the behaviour is unchanged.
   */
  private allowTokensWhere(allowTokens?: string[]): { [Sequelize.Op.or]?: any[] } {
    if (!allowTokens) return {};
    return { [Sequelize.Op.or]: [{ allow_tokens: [] }, { allow_tokens: { [Sequelize.Op.overlap]: allowTokens } }] };
  }

  // Check that a row exists and the caller's tokens allow writing it.
  async isWritableById(id: string, allowTokens: string[]): Promise<boolean> {
    const record = await this.model.findOne({ where: { id, ...this.allowTokensWhere(allowTokens) }, attributes: ['id'] });
    return !!record;
  }

  // Update a record
  async update(
    id: string,
    {
      registerId,
      keyId,
      data,
      meta,
      user,
      searchString,
      searchString2,
      searchString3,
      person,
      signature,
      isEncrypted,
      allowTokens,
    }: Partial<RecordCreateRaw>,
    _addToHistory?: boolean,
    historyMeta?: {
      accessInfo?: { userId?: string; userName?: string };
    },
    isSkipDataUpdating: boolean = false,
    writeAllowTokens?: string[],
  ): Promise<ModelUpdateResponse<RecordEntity>> {
    // Prepare RAW.
    const recordToUpdateRaw = this.removeUndefinedProperties({
      register_id: registerId,
      key_id: keyId,
      data,
      meta: { ...(meta || {}), user, person, historyMeta },
      updated_by: user,
      search_string: this.normalizeSearchString(searchString),
      search_string_2: this.normalizeSearchString(searchString2),
      search_string_3: this.normalizeSearchString(searchString3),
      is_encrypted: isEncrypted,
      signature: signature,
      allow_tokens: allowTokens,
    });

    await getAfterhandler().validateRecord(recordToUpdateRaw, 'update');

    if (isSkipDataUpdating) {
      delete recordToUpdateRaw.data; // Do not update record data. For example: it is possible that record will be updated by user at the time of indexation, and we will roll back changes.
    }

    // DB query.
    // With `writeAllowTokens` the row check is part of the write itself, so a foreign or missing row changes nothing.
    // New row tokens must keep every token the row carries (they cannot be dropped by a restricted caller).
    const keepTokensWhere = writeAllowTokens && allowTokens ? { allow_tokens: { [Sequelize.Op.contained]: allowTokens } } : {};
    const [updatedRowsCount, [updatedRecordRaw]] = await this.model.update(recordToUpdateRaw, {
      where: { id, ...keepTokensWhere, ...this.allowTokensWhere(writeAllowTokens) },
      returning: true,
      individualHooks: true,
    });
    // Nothing was written: no history row exists, so do not create afterhandlers.
    if (writeAllowTokens && !updatedRecordRaw) return { data: undefined, updating: { rowsCount: 0 } };
    const updatedRecordEntity = new RecordEntity(updatedRecordRaw);

    // Saving to history occurs through a SQL trigger.

    // Create afterhandlers.
    await this.historyModel.createAfterhandlers(updatedRecordEntity.id, user, keyId);

    return { data: updatedRecordEntity, updating: { rowsCount: updatedRowsCount } };
  }

  // Update record properties.
  // `validate` gets the patched (not yet saved) data and returns validation errors; any error aborts the write.
  // It runs on the row read under the token filter, right before the save.
  async updatePatch(
    id: string,
    keyId: number,
    properties: Array<{ path: string; previousValue: any; value: any }>,
    allowTokens?: string[],
    validate?: (data: any, recordId: string) => Promise<any[]>,
  ): Promise<RecordEntity | undefined> {
    const where: any = { ...(isNaN(+id) ? { id } : { key_id: keyId, search_string: id.toString() }), ...this.allowTokensWhere(allowTokens) };
    const record = await this.model.findOne({
      where,
    });
    if (!record) return;
    const searchStrings = {
      search_string: record.search_string,
      search_string_2: record.search_string_2,
      search_string_3: record.search_string_3,
    };
    for (const { path, previousValue, value } of properties) {
      // Update prop
      if (!path.includes('.')) {
        record[path] = value;
        continue;
      }
      record.set({ [path]: value });

      // Update search strings
      Object.keys(searchStrings).forEach((key) => {
        if (searchStrings[key] === previousValue.toString()) {
          record[key] = value;
        }
      });
    }

    if (validate) {
      const validatorErrors = await validate(JSON.parse(JSON.stringify(record.data ?? {})), record.id);
      if (validatorErrors.length > 0) throw new PatchValidationError(validatorErrors);
    }

    return new RecordEntity(await record.save());
  }

  // Update a record data field.
  async updateByDataField(
    { keyId, registerId, record, dataFieldName, dataFieldValue },
    writeAllowTokens?: string[],
  ): Promise<ModelUpdateResponse<RecordEntity>> {
    // Prepare RAW.
    const recordToUpdateRaw = this.removeUndefinedProperties({
      register_id: registerId,
      key_id: keyId,
      data: record.data,
      meta: record.meta,
      updated_by: record.user,
      search_string: this.normalizeSearchString(record.searchString),
      search_string_2: this.normalizeSearchString(record.searchString2),
      search_string_3: this.normalizeSearchString(record.searchString3),
      signature: record.signature,
    });

    await getAfterhandler().validateRecord(recordToUpdateRaw, 'update');

    // DB query.
    const [updatedRowsCount, [updatedRecordRaw]] = await this.model.update(recordToUpdateRaw, {
      where: { key_id: keyId, register_id: registerId, data: { [dataFieldName]: dataFieldValue }, ...this.allowTokensWhere(writeAllowTokens) },
      returning: true,
      individualHooks: true,
    });
    if (writeAllowTokens && !updatedRecordRaw) return { data: undefined, updating: { rowsCount: 0 } };
    const updatedRecordEntity = new RecordEntity(updatedRecordRaw);

    // Create afterhandlers.
    await this.historyModel.createAfterhandlers(updatedRecordEntity.id, updatedRecordEntity.updatedBy, keyId);

    return { data: updatedRecordEntity, updating: { rowsCount: updatedRowsCount } };
  }

  // Delete a record.
  async delete(id: string, user?: string, person?: any, historyMeta?: any): Promise<{ data: number }> {
    // Find existing record that should be deleted.
    const recordToDeleteRaw = await this.findById(id);

    await getAfterhandler().validateRecord(recordToDeleteRaw, 'delete');

    const { data: recordToDeleteEntity } = recordToDeleteRaw;

    // Write meta info for correct recording to history. SQL trigger will use this info while recording information about deleting.
    const [, [updatedRecordRaw]] = await this.model.update(
      { ...recordToDeleteEntity, meta: { ...(recordToDeleteEntity.meta || ({} as any)), person, historyMeta } },
      {
        where: { id },
        returning: true,
        individualHooks: true,
      },
    );
    const updatedRecordEntity = new RecordEntity(updatedRecordRaw);

    // DB query.
    const deletedRowsCount = await this.model.destroy({ where: { id } });

    // Create afterhandlers.
    await this.historyModel.createAfterhandlers(id, user || updatedRecordEntity.updatedBy, updatedRecordEntity.keyId);

    return { data: deletedRowsCount };
  }

  // Bulk delete records.
  async bulkDelete(
    filters: { [key: string]: any },
    recordsToRemove: number,
    removeCounterCb: (removedRecords: number) => void,
    user = 'system',
    person = { id: null, name: null },
    historyMeta = { accessInfo: { userId: null, userName: null } },
  ): Promise<{ removedRecords: number; nonRemovedRecords: number }> {
    // Check filters.
    if (!filters.key_id) throw new Error('Key ID is required filter for bulk delete.');

    // Find record that should be deleted.
    const recordsToDelete = await this.model.findAll({ where: filters, attributes: ['id'] });

    // Delete records.
    let removedRecords = 0;
    for (const record of recordsToDelete) {
      const { id } = record;
      await this.delete(id, user, person, historyMeta);
      removedRecords++;
      removeCounterCb(removedRecords);
    }

    // Response counters.
    const difference = recordsToRemove - removedRecords;
    return { removedRecords: removedRecords, nonRemovedRecords: difference };
  }

  // Get all records in raw format for EDESSB.
  async getAllEdessb(options: { filter: any }): Promise<any[]> {
    const { filter } = options;

    const result = await this.model.findAll({
      where: filter,
      order: [['id', 'asc']],
    });

    return result;
  }

  // Normalize search string.
  normalizeSearchString(searchString: string) {
    return searchString ? `${searchString}`.toLowerCase() : searchString;
  }

  /**
   * Build sort entries for the Sequelize `order` option.
   * Allowed fields: the whitelisted record columns and `data.<path>` JSON paths.
   * @param {Object} sort = { "data.sumGov": "asc", "created_at": "asc", ... }
   * @return {Promise<[]>} = [ { "val": "\"record\".\"data\"->'sumGov' ASC" }, [ "created_at", "ASC" ], ... ]
   * @throws {InvalidSortError} When the sort has an unknown field, invalid path or invalid shape.
   */
  async getSortEntriesAsArray(sort: any) {
    if (sort === 'null' || sort === undefined || sort === null) {
      return [];
    }

    let entries: any[];
    if (Object.prototype.toString.call(sort) === '[object Object]') {
      entries = Object.entries(sort);
    } else if (Array.isArray(sort)) {
      if (!sort.every((entry) => Array.isArray(entry) && entry.length === 2)) {
        throw new InvalidSortError();
      }
      entries = sort;
    } else {
      throw new InvalidSortError();
    }

    if (entries.length > MAX_SORT_ENTRIES) {
      throw new InvalidSortError();
    }

    const result: any[] = [];
    for (const [field, direction] of entries) {
      if (typeof field !== 'string' || typeof direction !== 'string') {
        throw new InvalidSortError(String(field));
      }
      const orderValue = direction.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

      if (field.indexOf('.') < 0) {
        if (!SORTABLE_COLUMNS.includes(field)) {
          throw new InvalidSortError(field);
        }
        result.push([field, orderValue]);
        continue;
      }

      const parts = field.split('.');
      if (parts[0] !== SORT_JSON_ROOT || parts.length < 2 || !parts.every((part) => SORT_PATH_SEGMENT_REGEX.test(part))) {
        throw new InvalidSortError(field);
      }
      const sqlJsonPath = parts
        .slice(1)
        .map((element) => `'${element}'`)
        .join('->');
      result.push(Sequelize.literal(`"${this.model.name}"."${SORT_JSON_ROOT}"->${sqlJsonPath} ${orderValue}`));
    }

    return result;
  }

  /**
   * @param {number} keyId Encrypt records of this key
   * @param {boolean} isEncrypted Encrypt or decrypt
   * @param {number} limit Limit of records to encrypt in one batch
   * @returns {Promise<void>}
   * @throws {Error}
   */
  async batchEncrypt(keyId, isEncrypted, limit = 1000) {
    const transaction = await this.model.sequelize.transaction();

    let count = 0;
    try {
      const records = await this.model.findAll({
        where: { key_id: keyId, is_encrypted: !isEncrypted },
        limit,
        transaction,
      });

      for (const record of records) {
        record.is_encrypted = isEncrypted;
        // Force sequelize encrypting setter to trigger
        record.data = { ...record.data };
        await record.save({ transaction });
        count++;
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    return count;
  }
}

export interface RecordCreateRaw {
  id: string;
  registerId: number;
  keyId: number;
  data: any;
  meta: any;
  user: string;
  allowTokens: string[];
  searchString: string;
  searchString2: string;
  searchString3: string;
  person: any;
  signature: string;
  isEncrypted: boolean;
}
