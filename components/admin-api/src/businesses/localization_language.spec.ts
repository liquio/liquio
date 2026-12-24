import { LocalizationLanguageBusiness } from './localization_language';
import { resetAppContext, setAppContext } from '../lib/context';
import { LocalizationLanguageModel } from '../models/localization_language';

jest.mock('../models/localization_language');

describe('LocalizationLanguageBusiness', () => {
  let business: LocalizationLanguageBusiness;
  let model: jest.Mocked<LocalizationLanguageModel>;
  let transaction: { commit: jest.Mock; rollback: jest.Mock };

  const file = (...codes: unknown[]) => JSON.stringify(codes.map((code) => ({ code, name: {} })));

  beforeEach(() => {
    (LocalizationLanguageBusiness as any).singleton = undefined; // the singleton is private
    transaction = { commit: jest.fn(), rollback: jest.fn() };
    setAppContext({ db: { transaction: jest.fn().mockResolvedValue(transaction) }, log: { save: jest.fn() } });
    business = new LocalizationLanguageBusiness({});
    model = business.localizationLanguageModel as jest.Mocked<LocalizationLanguageModel>;
    model.getListByCodes.mockResolvedValue([]);
  });

  afterEach(() => {
    resetAppContext();
  });

  it.each([
    ['eng', 'eng'],
    ['en-GB', 'en-GB'],
    ['EN', 'EN'],
    ['', ''],
    [12, '12'],
    ['x'.repeat(100), 'x'.repeat(20)],
    [undefined, 'undefined'],
  ])('rejects an import with code %p and saves nothing', async (code, reported) => {
    const imported = business.import(file('en', code), { force: true });

    await expect(imported).rejects.toMatchObject({
      httpStatusCode: 422,
      isPublic: true,
      message: `Language code must be two lowercase letters: ${reported}`,
    });
    expect(model.createLocalizationLanguage).not.toHaveBeenCalled();
    expect(model.updateLocalizationLanguage).not.toHaveBeenCalled();
  });

  it('creates new languages from a file with valid codes', async () => {
    await business.import(file('en', 'uk', 'ua'));

    expect(model.createLocalizationLanguage).toHaveBeenCalledTimes(3);
    expect(transaction.commit).toHaveBeenCalled();
  });

  it('refuses to overwrite a language without force', async () => {
    model.getListByCodes.mockResolvedValue([{} as any]);

    await expect(business.import(file('en'))).rejects.toThrow('Localization language already exists.');
    expect(transaction.rollback).toHaveBeenCalled();
  });

  it('overwrites a language with force', async () => {
    model.getListByCodes.mockResolvedValue([{} as any]);

    await business.import(file('en'), { force: true });

    expect(model.updateLocalizationLanguage).toHaveBeenCalledTimes(1);
    expect(transaction.commit).toHaveBeenCalled();
  });

  it('deletes a language with a three-letter code', async () => {
    await business.deleteLocalizationLanguage({ code: 'eng' });

    expect(model.deleteLocalizationLanguage).toHaveBeenCalledWith({ code: 'eng' });
  });
});
