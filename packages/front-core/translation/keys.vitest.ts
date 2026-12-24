import { describe, expect, it } from 'vitest';

// Relative paths: admin-front resolves `translation/uk-UA` to its own file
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

const expectText = (key: string) => {
  locales.forEach(([file, texts]) => {
    const text = textOf(texts, key);
    expect(typeof text === 'string' && text.trim().length > 0, `${file} ${key}`).toBe(true);
  });
};

const placeholdersOf = (text: unknown) =>
  [...new Set(String(text).match(/\{\{[^{}]*\}\}/g))].sort();

describe('translation keys', () => {
  it.each([...usedKeys, ...newKeys, ...popupKeys])('has a text for %s', expectText);

  it.each([...usedKeys, ...newKeys, ...popupKeys, ...placeholderKeys])(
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
