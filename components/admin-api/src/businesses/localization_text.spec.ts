import { LocalizationTextBusiness } from './localization_text';
import { resetAppContext, setAppContext } from '../lib/context';
import { LocalizationTextModel } from '../models/localization_text';

jest.mock('../models/localization_text');

describe('LocalizationTextBusiness.import', () => {
  let business: LocalizationTextBusiness;
  let model: jest.Mocked<LocalizationTextModel>;
  let transaction: { commit: jest.Mock; rollback: jest.Mock };

  const file = (...codes: unknown[]) => JSON.stringify(codes.map((code) => ({ localizationLanguageCode: code, key: 'k', value: 'v' })));

  beforeEach(() => {
    (LocalizationTextBusiness as any).singleton = undefined; // the singleton is private
    transaction = { commit: jest.fn(), rollback: jest.fn() };
    setAppContext({ db: { transaction: jest.fn().mockResolvedValue(transaction) }, log: { save: jest.fn() } });
    business = new LocalizationTextBusiness({});
    model = business.localizationTextModel as jest.Mocked<LocalizationTextModel>;
    model.getListByCodeAndKey.mockResolvedValue([]);
  });

  afterEach(() => {
    resetAppContext();
  });

  it.each(['eng', 'en-GB', 'EN', '', 12])('rejects an import with code %p and saves nothing', async (code) => {
    const imported = business.import(file('en', code), { force: true });

    await expect(imported).rejects.toMatchObject({
      httpStatusCode: 422,
      isPublic: true,
      message: `Language code must be two lowercase letters: ${code}`,
    });
    expect(model.createLocalizationText).not.toHaveBeenCalled();
    expect(model.updateLocalizationText).not.toHaveBeenCalled();
  });

  it('creates new texts from a file with valid codes', async () => {
    await business.import(file('en', 'uk', 'ua'));

    expect(model.createLocalizationText).toHaveBeenCalledTimes(3);
    expect(transaction.commit).toHaveBeenCalled();
  });

  it('refuses to overwrite a text without force', async () => {
    model.getListByCodeAndKey.mockResolvedValue([{}] as any);

    await expect(business.import(file('en'))).rejects.toThrow('Localization text already exists.');
    expect(transaction.rollback).toHaveBeenCalled();
  });

  it('overwrites a text with force', async () => {
    model.getListByCodeAndKey.mockResolvedValue([{}] as any);

    await business.import(file('en'), { force: true });

    expect(model.updateLocalizationText).toHaveBeenCalledTimes(1);
    expect(transaction.commit).toHaveBeenCalled();
  });
});
