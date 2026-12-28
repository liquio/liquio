import { describe, expect, it } from 'vitest';

// Relative paths: admin-front resolves `translation/uk-UA` to its own file
import adminUkUA from '../../../components/admin-front/src/application/translation/uk-UA';
import deDE from './de-DE';
import enGB from './en-GB';
import frFR from './fr-FR';
import nlNL from './nl-NL';
import ukUA from './uk-UA';

type Texts = Record<string, Record<string, unknown> | string>;

const locales: [string, Texts][] = [
  ['en-GB', enGB as unknown as Texts],
  ['uk-UA', ukUA as unknown as Texts],
  ['de-DE', deDE as unknown as Texts],
  ['fr-FR', frFR as unknown as Texts],
  ['nl-NL', nlNL as unknown as Texts]
];

// A key is `Namespace.name`; the name itself may contain dots, as server messages do
const textOf = (texts: Texts, key: string): unknown => {
  const dot = key.indexOf('.');
  const namespace = texts[key.slice(0, dot)] as Record<string, unknown> | undefined;
  return namespace?.[key.slice(dot + 1)];
};

const keysOf = (namespace: string, names: string) =>
  names.split(' ').map((name) => `${namespace}.${name}`);

// Keys used by pages that no locale, or no English or Ukrainian locale, had
const usedKeys = [
  ...keysOf('ElasticSettings', 'maxDateMessage invalidDateMessage'),
  'Navigator.Profile',
  'ReportListPage.HtmlTemplate',
  'MessageTemplatesList.DeleteStatus',
  'WorkflowAdminPage.DocumentTemplate',
  'WorkflowProcesses.Unnamed',
  ...keysOf('TaskPage', 'Number month IsGenerated NoData'),
  ...keysOf(
    'TaskPage',
    'PdfPreviewFirstPage PdfPreviewPreviousPage PdfPreviewNextPage PdfPreviewLastPage'
  ),
  'RegistryPage.Registry',
  ...keysOf('Elements', 'Back selectAll selectRow SearchBy Registry'),
  'FileDataTable.Unnamed',
  'DebugLogs.DebugLogsResult',
  'EnabledMockPage.Users'
];

// Keys that the pages replacing hardcoded texts are going to use
const newKeys = [
  ...keysOf('Errors', 'PaymentProviderError FailSavingUnitMembersConflict'),
  'Errors.User names are not equal.',
  'Errors.Signed name does not match required.',
  'ReportListPage.NoReportData',
  'UnitPage.AllowTokens',
  ...keysOf('UserProcessesListPage', 'ReportTitle ReportDate ReportFilters ReportCount'),
  ...keysOf('UserProcessesListPage', 'ReportAction ReportActionTime ReportUserName'),
  ...keysOf('UserProcessesListPage', 'ReportUserId ReportDocumentId ReportIp ReportPage'),
  ...keysOf('Settings', 'ImportDescription ExportDescription'),
  'TagsListPage.TagPreview',
  'WorkflowAdminPage.IsPersonal',
  ...keysOf('UserListPage', 'AddUserIpn AddUserInvalidValue AddUserOnlyCyrillic'),
  'UserListPage.AddUserNeedsLetters',
  ...keysOf('TaskPage', 'TimerHours TimerMinutes TimerSeconds NoEncryptionCertificate'),
  'DebugTools.CheckValidFunctionTitle',
  ...keysOf('RegistryPage', 'RestoreDate RestoreTime'),
  ...keysOf('MessagePage', 'UnknownToken UnknownWidget')
];

// Pop-up messages that had no text
const popupKeys = [
  ...keysOf('Errors', 'FailDeletingEvent FailFetchingWorkflowTags FailLoadingDocument'),
  ...keysOf('Errors', 'FailGettingSignData FailSendSigningRejection FailSetTaskDueDate'),
  ...keysOf('Errors', 'FailFetchingWorkflowStatuses FailFetchingWorkflowCategories'),
  ...keysOf('Errors', 'FailUpdatingWorkflowCategory FailCreatingWorkflowCategory'),
  ...keysOf('Errors', 'FailFetchingWorkflow FailFetchingWorkflows ErrorGettingQRTemplates'),
  ...keysOf('Errors', 'FailMarkInboxRead FailGettingMessages FailLoadingRegisterKeys'),
  ...keysOf('Errors', 'FailLoadingRegisterKeyRecord FailRestoringRegisters'),
  ...keysOf('Errors', 'FailClearExternalReaderCache FailDeletingDraft'),
  ...keysOf('Errors', 'FailLoadingWorkflowTemplate FailLoadingWorkflowCategories'),
  ...keysOf('Errors', 'FailLoadingWorkflowLogs FailImportingData HandlingUserExists'),
  'Errors.FailToGetUserSettings'
];

// Keys that pages use and that no language had a text for
const gapKeys = [
  ...keysOf('RegistryListAdminPage', 'KeyName KeyDescription'),
  ...keysOf('TaskPage', 'StepIndex Check'),
  'EventsCalendar.status',
  ...keysOf('WorkflowLogs', 'Event Error Warning Restart'),
  'ProcessesListPage.Manager',
  ...keysOf('Errors', 'AImodelsGetGreetingMessageError AImodelsGetHotActionPromptsError'),
  ...keysOf('Errors', 'AImodelsPromptError AImodelsGetAssistantSessionIdError'),
  ...keysOf('Errors', 'AImodelsGetBuilderSessionIdError AImodelsGetChatHistoryError'),
  ...keysOf('Errors', 'AImodelsGetBuilderHistoryError AImodelsAssistantChatHistoryError'),
  ...keysOf('Errors', 'AImodelsDeleteCodeGenerationChatHistoryError'),
  ...keysOf('Errors', 'AImodelsSendAnomaliesAnalyzeError'),
  ...keysOf('Errors', 'AImodelsSendSchemaToGenerateTechSpecsError'),
  ...keysOf('Errors', 'GetFavoritesError AddFavoritesError DeleteFavoritesError')
];

// A key and the key that already has a text for the same word
const sameTexts = [
  ['RegistryListAdminPage.KeyName', 'KeyListAdminPage.KeyName'],
  ['RegistryListAdminPage.KeyDescription', 'KeyListAdminPage.KeyDescription'],
  ['EventsCalendar.status', 'GeojsonMap.status'],
  ...['Event', 'Error', 'Warning', 'Restart'].map((name) => [
    `WorkflowLogs.${name}`,
    `ProcessesListPage.${name}`
  ])
];

// Page titles that are translated, although the browser tab once seemed to show the key
const pageTitles = [
  'Settings.SettingsTitle',
  'UnitPage.Unit',
  'UnitsListPage.UnitList',
  'UserProcessesListPage.UserProcessesListPageTitle',
  'ProcessesListPage.JournalPageTitle',
  'ProcessesListPage.JournalListPageTitle',
  'WorkflowCategoryListPage.WorkflowCategoryList',
  'NumberTemplateListPage.NumberTemplateList',
  'WorkflowProcesses.WorkflowProcesses',
  'WorkflowAdminPage.AdminWorkflow',
  'WorkflowListPage.TrashPage',
  'UserProfile.EditUserHeader'
];

// Texts whose placeholders differed between languages
const placeholderKeys = [
  ...keysOf('Errors', 'ImportSuccess ImportUnitsSuccess NumberTemplateAlreadyExists'),
  'TasksListSearch.FiltersNumber',
  'EJV.SchemaNotFound',
  'UserProfile.TextWaitForCode',
  ...keysOf('UnitsListPage', 'OverwriteUnitsConfirmationText OverwriteUnitsConfirmationOne'),
  'UnitsListPage.LoadingCount',
  'DiiaSignForm.DiiaSignDocuments'
];

// The title of a route and the namespace of the translator that receives it
const routeTitles = [
  'PageTitles.elasticSettings',
  'PageTitles.KibanaReportList',
  'PageTitles.DebugLogs',
  'DebugLogs.DebugLogs',
  'ProcessesListPage.JournalPageTitle',
  'FileLibrary.FileLibrary'
];

const namesOf = (texts: Texts, namespace: string) =>
  Object.keys((texts[namespace] as Record<string, unknown> | undefined) ?? {});

// Admin-front shows its own Ukrainian texts on top of the shared ones
const ukrainian = [ukUA as unknown as Texts, adminUkUA as unknown as Texts];

// Keys that have a text in both English and Ukrainian
const sharedKeys = Object.entries(enGB as unknown as Texts).flatMap(([namespace, texts]) =>
  typeof texts === 'string'
    ? []
    : Object.keys(texts)
        .filter((name) => ukrainian.some((uk) => namesOf(uk, namespace).includes(name)))
        .map((name) => `${namespace}.${name}`)
);

const translated = locales.filter(([file]) => ['de-DE', 'fr-FR', 'nl-NL'].includes(file));

const expectText = (key: string) => {
  locales.forEach(([file, texts]) => {
    const text = textOf(texts, key);
    expect(typeof text === 'string' && text.trim().length > 0, `${file} ${key}`).toBe(true);
  });
};

const placeholdersOf = (text: unknown) =>
  [...new Set(String(text).match(/\{\{[^{}]*\}\}/g))].sort();

// A letter of one alphabet that imitates a letter of the other breaks search. An apostrophe is
// a part of a Ukrainian word; braces, hyphens and digits separate words.
const mixedWordsOf = (text: unknown, key: string): string[] => {
  if (typeof text === 'object' && text !== null) {
    return Object.entries(text).flatMap(([name, value]) =>
      mixedWordsOf(value, key ? `${key}.${name}` : name)
    );
  }

  return (String(text).match(/[\p{L}'’ʼ]+/gu) ?? [])
    .filter((word) => /\p{Script=Latin}/u.test(word) && /\p{Script=Cyrillic}/u.test(word))
    .map((word) => `${key}: ${word}`);
};

describe('translation keys', () => {
  it.each([...usedKeys, ...newKeys, ...popupKeys, ...gapKeys])('has a text for %s', expectText);

  it('names February in English', () => {
    expect(textOf(enGB as unknown as Texts, 'DatePicker.February')).toBe('February');
  });

  it.each([
    ['shared', ukUA],
    ['admin-front', adminUkUA]
  ])('has no word of mixed Latin and Cyrillic letters in the %s Ukrainian texts', (_file, texts) => {
    expect(mixedWordsOf(texts, '')).toEqual([]);
  });

  it.each(sameTexts)('has the same text for %s as for %s', (key, other) => {
    locales.forEach(([file, texts]) => {
      expect(textOf(texts, key), file).toBeDefined();
      expect(textOf(texts, key), file).toBe(textOf(texts, other));
    });
  });

  it('numbers a task step with its title', () => {
    locales.forEach(([file, texts]) => {
      expect(placeholdersOf(textOf(texts, 'TaskPage.StepIndex')), file).toEqual([
        '{{index}}',
        '{{title}}'
      ]);
    });
  });

  it.each(pageTitles)('has the page title %s', expectText);

  it.each([...usedKeys, ...newKeys, ...popupKeys, ...placeholderKeys, ...gapKeys])(
    'has the same placeholders in every language for %s',
    (key) => {
      const found = locales
        .map(([, texts]) => textOf(texts, key))
        .filter((text) => text !== undefined);
      const expected = placeholdersOf(found[0]);

      expect(found.length).toBeGreaterThan(0);
      found.forEach((text) => expect(placeholdersOf(text), String(text)).toEqual(expected));
    }
  );

  it.each([
    ['en-GB', enGB as unknown as Texts, 'JsonSchemaEditor.Unzr'],
    ['fr-FR', frFR as unknown as Texts, 'UserLoginJournal.LoginAction']
  ])('has no Cyrillic letters in %s %#', (_file, texts, key) => {
    expect(textOf(texts, key)).toMatch(/^[^\u0400-\u04FF]+$/);
  });

  it.each(locales)('gives a two-letter language code as the example in %s', (_file, texts) => {
    expect(textOf(texts, 'TranslationsPage.langCode')).toMatch(/ en\)$/);
  });

  it.each(routeTitles)('has the route title %s', expectText);

  it.each(translated)('has every English and Ukrainian key in %s', (_file, texts) => {
    // A text that is empty in English is empty on purpose
    const missing = sharedKeys.filter((key) => {
      const text = textOf(texts, key);
      const isEmpty = textOf(enGB as unknown as Texts, key) === '';
      // a list holds the plural forms of one text
      const isText = typeof text === 'string' || Array.isArray(text);
      return !isText || (!isEmpty && String(text).trim() === '');
    });

    expect(sharedKeys.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it.each(translated)('has the English placeholders in %s', (_file, texts) => {
    const different = sharedKeys.filter((key) => {
      const expected = placeholdersOf(textOf(enGB as unknown as Texts, key));
      return placeholdersOf(textOf(texts, key)).join() !== expected.join();
    });

    expect(different).toEqual([]);
  });

  it.each(['CabinetMenuPage', 'FileLibrary', 'KibanaReports'])(
    'has the same keys in all languages for %s',
    (namespace) => {
      const expected = namesOf(enGB as unknown as Texts, namespace).sort();
      const uk = new Set(ukrainian.flatMap((texts) => namesOf(texts, namespace)));

      expect(expected.length).toBeGreaterThan(0);
      expect([...uk].sort()).toEqual(expected);
      translated.forEach(([file, texts]) =>
        expect(namesOf(texts, namespace).sort(), file).toEqual(expected)
      );
    }
  );

  it.each(['User names are not equal.', 'Signed name does not match required.'])(
    'shows the same text in the pop-up and on the task page for %s',
    (message) => {
      locales.forEach(([file, texts]) => {
        const onPage = textOf(texts, `TaskPage.${message}`);
        if (onPage !== undefined) {
          expect(textOf(texts, `Errors.${message}`), file).toBe(onPage);
        }
      });
    }
  );
});
