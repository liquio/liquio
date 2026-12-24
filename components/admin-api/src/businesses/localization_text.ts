import { LocalizationTextModel } from '../models/localization_text';
import { assertLanguageCode } from '../lib/language_code';
import { toLogUser } from '../lib/log_sanitize';
import { PublicError } from '../lib/public_error';
import { getDb, getLog } from '../lib/context';

/**
 * Localization text business.
 */
export class LocalizationTextBusiness {
  private static singleton: LocalizationTextBusiness;

  public config: object;
  public localizationTextModel: LocalizationTextModel;

  /**
   * Constructor.
   * @param {object} config Config object.
   */
  constructor(config) {
    // Define singleton.
    if (!LocalizationTextBusiness.singleton) {
      this.config = config;
      this.localizationTextModel = new LocalizationTextModel();
      LocalizationTextBusiness.singleton = this;
    }

    // Return singleton.
    return LocalizationTextBusiness.singleton;
  }

  /**
   * Get all localization texts with pagination.
   * @returns {Promise<LocalizationTextEntity[]>}
   */
  async getListWithPagination(params) {
    return await this.localizationTextModel.getListWithPagination(params);
  }

  /**
   * Get all localization texts grouped by keys with pagination.
   * @returns {Promise<LocalizationTextEntity[]>}
   */
  async getListByKeysWithPagination(params) {
    return await this.localizationTextModel.getListByKeysWithPagination(params);
  }

  /**
   * Create localization text.
   * @returns {Promise<LocalizationTextEntity[]>}
   */
  async createLocalizationText(params) {
    return await this.localizationTextModel.createLocalizationText(params);
  }

  /**
   * Update localization text.
   * @returns {Promise<LocalizationTextEntity[]>}
   */
  async updateLocalizationText(params) {
    return await this.localizationTextModel.updateLocalizationText(params);
  }

  /**
   * Delete localization text.
   * @returns {Promise<number>}
   */
  async deleteLocalizationText(params) {
    return await this.localizationTextModel.deleteLocalizationText(params);
  }

  /**
   * Export.
   * @param {object[]} codesKeysList CodesKeysList. [{localizationLanguageCode: 'en', key: 'Будинок'}, ...]
   * @returns {Promise<string>}
   */
  async export(codesKeysList) {
    return this.localizationTextModel.getListByCodeAndKey(codesKeysList);
  }

  /**
   * Import.
   * @param {string} dataRaw Raw (string) data.
   * @param {object} params params.
   * @param {boolean} params.force Force.
   * @param {object} params.person Person.
   * @returns {Promise<boolean>}
   */
  async import(dataRaw, { force = false, person }: { force?: boolean; person?: string } = {}) {
    const data = JSON.parse(dataRaw);
    for (const text of data) {
      assertLanguageCode(text.localizationLanguageCode);
    }

    const transaction = await getDb().transaction();
    try {
      for (const text of data) {
        const { localizationLanguageCode, key } = text;
        const [exisitingLocalizationText] = await this.localizationTextModel.getListByCodeAndKey([{ localizationLanguageCode, key }]);
        if (exisitingLocalizationText && force === false) {
          throw new PublicError('Localization text already exists.');
        }
        if (exisitingLocalizationText) {
          await this.localizationTextModel.updateLocalizationText(text, { transaction });
        } else {
          await this.localizationTextModel.createLocalizationText(text, { transaction });
        }
      }

      await transaction.commit();
      getLog().save('user-imported-localization-texts', { user: toLogUser(person), data });
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
    return true;
  }
}
