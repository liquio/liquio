import React from 'react';
import { useTranslate } from 'react-translate';
import { useDispatch } from 'react-redux';
import { makeStyles } from '@mui/styles';
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Button,
  IconButton,
  Tooltip,
  FormGroup,
  FormControlLabel,
  Checkbox,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  CircularProgress
} from '@mui/material';
import ExplicitIcon from '@mui/icons-material/Explicit';
import AddIcon from '@mui/icons-material/Add';
import ClearIcon from '@mui/icons-material/Clear';
import EditIcon from '@mui/icons-material/Edit';
import LanguageIcon from '@mui/icons-material/Language';
import { SchemaForm, handleChangeAdapter, validateData } from 'components/JsonSchema';
import ProgressLine from 'components/Preloader/ProgressLine';
import ConfirmDialog from 'components/ConfirmDialog';
import DataTableRaw from 'components/DataTable';
import LeftSidebarLayout, { Content } from 'layouts/LeftSidebar';
import asModulePage from 'hooks/asModulePage';
import useTable from 'services/dataTable/useTable';
import {
  getLanguages,
  createLanguage,
  deleteLanguage,
  createTranslation,
  updateTranslation,
  deleteTranslation,
  exportLanguages,
  exportTexts,
  importLanguages,
  importTexts,
  searchLocalization
} from 'actions/multiLang';
import { addError, addMessage } from 'actions/error';
import DownloadIcon from 'assets/icons/gg_import.svg';
import ExportIcon from 'assets/icons/gg_export.svg';
import withStyles from '@mui/styles/withStyles';
import downloadBase64Attach from 'helpers/downloadBase64Attach';
import Message from 'components/Snackbars/Message';
import awaitDelay from 'helpers/awaitDelay';

const DataTable = DataTableRaw as unknown as React.ComponentType<Record<string, unknown>>;

const useStyles = makeStyles((theme: Record<string, unknown>) => ({
  root: {
    paddingTop: 20
  },
  lanCode: {
    fontSize: 20,
    fontWeight: 600,
    marginBottom: 10,
    marginTop: 20
  },
  langsList: {
    marginBottom: 20
  },
  checkbox: {
    '& svg': {
      fill: (theme.palette as Record<string, Record<string, unknown>>)?.primary?.main as string
    }
  },
  addActions: {
    marginTop: 10,
    display: 'flex',
    justifyContent: 'flex-end',
    '& button': {
      margin: 0
    }
  },
  dialogActions: {
    marginRight: 10
  }
}));

const ColorButton = withStyles((theme: Record<string, unknown>) => ({
  root: {
    color: theme.buttonBg as string,
    background: theme.searchInputBg as string,
    borderRadius: 4,
    paddingLeft: 10,
    '&:hover': {
      background: theme.listHover as string
    },
    '& svg': {
      fill: theme.buttonBg as string
    },
    '& img': {
      fill: theme.buttonBg as string
    }
  }
}))(Button as never) as unknown as React.ComponentType<Record<string, unknown>>;

interface LangCode {
  code: string;
  [key: string]: unknown;
}

interface LocalizationRecord {
  key?: string;
  localizationLanguageCode?: string;
  value?: string;
  createdAt?: string;
  [key: string]: unknown;
}

interface DeletingState {
  type: 'language' | 'translation';
  value: Record<string, unknown>;
}

interface TranslationsPageProps {
  loading?: boolean;
  location?: unknown;
  title?: string;
}

const TranslationsPage = ({ loading: loadingProp, location, title }: TranslationsPageProps) => {
  const t = useTranslate('TranslationsPage');
  const [open, setOpen] = React.useState(false);
  const [errors, setErrors] = React.useState<unknown[]>([]);
  const [langCodes, setLangCodes] = React.useState<LangCode[]>([]);
  const [langCode, setLangCode] = React.useState<Record<string, unknown>>({});
  const [deleting, setDeleting] = React.useState<DeletingState | false>(false);
  const [loading, setLoading] = React.useState(false);
  const [updating, setUpdating] = React.useState(false);
  const [openRecord, setOpenRecord] = React.useState(false);
  const [exportDialog, setExportDialog] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [chosenCodes, setChosenCodes] = React.useState<string[]>([]);
  const [record, setRecord] = React.useState<Record<string, unknown>>({});
  const [opening, setOpening] = React.useState<string | false>(false);
  const [editing, setEditing] = React.useState(false);
  const [recordValue, setRecordValue] = React.useState<LocalizationRecord[]>([]);

  const languagesRef = React.useRef<HTMLInputElement>(null);
  const textsRef = React.useRef<HTMLInputElement>(null);

  const dispatch = useDispatch();

  const classes = useStyles();

  const tableProps = useTable({
    dataURL: 'localization-texts-by-keys',
    sourceName: 'localizationTexts',
    autoLoad: true,
    searchFilterField: 'key'
  } as never) as unknown as {
    data: LocalizationRecord[];
    loading: boolean;
    rowsSelected: string[];
    actions: { load: () => void };
    [key: string]: unknown;
  };

  const schemaLangCode = React.useMemo(
    () => ({
      type: 'object',
      properties: {
        langCode: {
          type: 'string',
          darkTheme: true,
          variant: 'outlined',
          description: t('langCode'),
          pattern: '^[A-Za-z]{2}$',
          noMargin: true
        }
      },
      required: ['langCode']
    }),
    [t]
  );

  const schemaRecord = React.useMemo(() => {
    const schema: Record<string, unknown> = {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          darkTheme: true,
          variant: 'outlined',
          description: t('KeyName'),
          mask: 'LANG_***********************************************************',
          changeCase: 'toUpperCase',
          formatChars: {
            '*': '[A-Za-z_0-9.]'
          }
        },
        label: {
          control: 'text.block',
          htmlBlock: `
              <p>
                <span style="color: #fff;font-size: 16px;line-height: 19px;margin-bottom: 0px; font-weight: 500;display: inline-block;">
                  ${t('TranslatesLabel')}:
                </span>
              </p>
            `,
          noMargin: true
        }
      },
      required: ['key']
    };

    langCodes.forEach((item) => {
      (schema.properties as Record<string, unknown>)[item.code] = {
        type: 'string',
        darkTheme: true,
        variant: 'outlined',
        // The form evaluates a description as code: a bare `en` would name the page element
        // with that ID, a string literal is only the text
        description: JSON.stringify(item.code),
        ariaLabel: item.code,
        notRequiredLabel: '',
        checkRequired: '(a, b, c, value) => Object.keys(value).length < 2'
      };
    });

    return schema;
  }, [t, langCodes]);

  const fetchLocalizationsData = React.useCallback(async () => {
    const codes = (await dispatch(getLanguages() as never)) as LangCode[];
    setLangCodes(codes);
    setChosenCodes(codes.map((item) => item.code));
  }, [dispatch]);

  const handleCreateLocalization = React.useCallback(async () => {
    const validateErrors = validateData(langCode, schemaLangCode as never);

    setErrors(validateErrors as unknown[]);

    if (validateErrors && (validateErrors as unknown[]).length) {
      return;
    }

    try {
      await dispatch(
        createLanguage({
          code: (langCode.langCode as string).toLowerCase(),
          name: {},
          isActive: true
        }) as never
      );

      setLangCode({});

      fetchLocalizationsData();
    } catch (error) {
      console.error(error);
      dispatch(addError(new Error((error as Error).message)) as never);
    }
  }, [schemaLangCode, langCode, dispatch, fetchLocalizationsData]);

  const handleDeleteLocalization = React.useCallback(
    async (item: string) => {
      try {
        setLoading(true);
        await dispatch(deleteLanguage(item) as never);
        setLoading(false);
        setDeleting(false);
        fetchLocalizationsData();
      } catch (error) {
        dispatch(addError(new Error((error as Error).message)) as never);
        setLoading(false);
      }
    },
    [dispatch, fetchLocalizationsData]
  );

  const handleDeleteTranslation = React.useCallback(
    async (lanCode: string, key: string) => {
      try {
        setLoading(true);
        await dispatch(deleteTranslation(lanCode, key) as never);
        setLoading(false);
        setDeleting(false);
        tableProps.actions.load();
      } catch (error) {
        dispatch(addError(new Error((error as Error).message)) as never);
        setLoading(false);
      }
    },
    [dispatch, tableProps]
  );

  const handleDeleteItem = React.useCallback(() => {
    if (deleting && deleting.type === 'language') {
      handleDeleteLocalization(deleting?.value?.code as string);
    } else if (deleting && deleting.type === 'translation') {
      const keys = Object.keys(deleting.value).filter((key) => key !== 'value');

      keys.forEach((languageCode) => {
        handleDeleteTranslation(languageCode, deleting.value.value as string);
      });
    }
  }, [deleting, handleDeleteLocalization, handleDeleteTranslation]);

  const handleOpenRecord = React.useCallback(
    async (row: LocalizationRecord) => {
      setOpening(row?.value as string);

      setEditing(true);

      let result: LocalizationRecord[];
      try {
        result = (await dispatch(searchLocalization(row?.value as string) as never)) as LocalizationRecord[];
      } catch (error) {
        dispatch(addError(new Error((error as Error).message)) as never);
        return;
      } finally {
        setOpening(false);
      }

      const dataToSchema: Record<string, unknown> = {
        key: row?.value
      };

      result.forEach((item) => {
        dataToSchema[item?.localizationLanguageCode as string] = item?.value;
      });

      setOpenRecord(true);
      setRecordValue(result);

      setRecord(dataToSchema);
    },
    [dispatch]
  );

  const handleChangeRecord = React.useCallback(
    (value: Record<string, unknown>) => {
      setRecord(value);
    },
    [setRecord]
  );

  const handleCreateTranslation = React.useCallback(async () => {
    const validateErrors = validateData(record, schemaRecord as never);

    setErrors(validateErrors as unknown[]);

    if (validateErrors && (validateErrors as unknown[]).length) {
      return;
    }

    const codesToSave = langCodes
      .filter((item) => record[item.code])
      .map((item) => ({
        localizationLanguageCode: item.code,
        key: record?.key,
        value: record[item.code]
      }));

    setUpdating(true);

    const keyChanged = editing && recordValue.length > 0 && record?.key !== recordValue[0]?.key;

    try {
      const saveFunctions = async (item: { localizationLanguageCode: string; key: unknown; value: unknown }) => {
        if (
          !editing ||
          !recordValue.some((el) => el?.localizationLanguageCode === item?.localizationLanguageCode)
        ) {
          await dispatch(
            createTranslation({
              localizationLanguageCode: item?.localizationLanguageCode,
              key: item?.key,
              value: item?.value
            }) as never
          );
        } else if (keyChanged) {
          const oldKey = recordValue.find(
            (el) => el?.localizationLanguageCode === item?.localizationLanguageCode
          )?.key;
          await dispatch(deleteTranslation(item?.localizationLanguageCode, oldKey as string) as never);
          await dispatch(
            createTranslation({
              localizationLanguageCode: item?.localizationLanguageCode,
              key: item?.key,
              value: item?.value
            }) as never
          );
        } else {
          await dispatch(
            updateTranslation(item?.localizationLanguageCode, item?.key as string, {
              value: item?.value
            }) as never
          );
        }
      };

      for (let i = 0; i < codesToSave.length; i++) {
        await awaitDelay(250);
        await saveFunctions(codesToSave[i] as never);
      }

      if (recordValue.length > codesToSave.length) {
        const arrayForDelete = recordValue.filter(
          (el) =>
            !codesToSave.find(
              (item) => item.localizationLanguageCode === el?.localizationLanguageCode
            )
        );
        setLoading(true);
        for (let i = 0; i < arrayForDelete.length; i++) {
          await awaitDelay(250);
          await dispatch(
            deleteTranslation(
              arrayForDelete[i].localizationLanguageCode as string,
              arrayForDelete[i].key as string
            ) as never
          );
        }
        setLoading(false);
      }

      tableProps.actions.load();

      setUpdating(false);

      setOpenRecord(false);

      setEditing(false);

      setRecord({});
    } catch (error) {
      dispatch(addError(new Error((error as Error).message)) as never);
      setUpdating(false);
    }
  }, [schemaRecord, record, tableProps, langCodes, editing, dispatch]);

  const handleOpenExport = React.useCallback(() => {
    setExportDialog(true);
  }, []);

  const handleExportLanguage = React.useCallback(async () => {
    if (exporting) return;

    setExporting(true);

    const blob = (await dispatch(
      exportLanguages({
        codes: chosenCodes
      }) as never
    )) as Blob | Error;

    if (blob instanceof Error) {
      dispatch(addMessage(new Message('ExportTranslationError', 'error')) as never);
      setExporting(false);
      return;
    }

    const fileName = `languages-${new Date().toISOString()}.bpmn`;

    downloadBase64Attach({ fileName }, blob as never);

    setExporting(false);

    dispatch(addMessage(new Message('ExportTranslatesSuccess', 'success')) as never);
  }, [dispatch, chosenCodes, tableProps.data, exporting]);

  const handleExportTexts = React.useCallback(async () => {
    if (exporting) return;

    const chosenTexts = tableProps.data
      .filter((item) => tableProps.rowsSelected.includes(item?.key as string))
      .flatMap((item) => {
        const languages = Object.keys(item).filter((key) => key !== 'key');

        return languages.map((language) => ({
          localizationLanguageCode: language,
          key: item.key
        }));
      });

    setExporting(true);

    const blob = (await dispatch(
      exportTexts({
        texts: chosenTexts
      }) as never
    )) as Blob | Error;

    if (blob instanceof Error) {
      dispatch(addMessage(new Message('ImportTranslatesError', 'error')) as never);
      setExporting(false);
      return;
    }

    const fileName = `translations-${new Date().toISOString()}.bpmn`;

    downloadBase64Attach({ fileName }, blob as never);

    setExporting(false);

    dispatch(addMessage(new Message('ExportTranslatesSuccess', 'success')) as never);
  }, [dispatch, chosenCodes, tableProps.data, tableProps.rowsSelected, exporting]);

  const handleChoseExportLangFile = React.useCallback(() => {
    languagesRef.current?.click();
  }, []);

  const handleImportLanguages = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      if (exporting) return;

      const file = event.target.files?.[0];

      if (!file) return;

      setImporting(true);

      const result: unknown = await dispatch(importLanguages(file) as never);

      setImporting(false);

      if (result instanceof Error) {
        dispatch(addMessage(new Message('ImportTranslatesError', 'error')) as never);
        return;
      }

      tableProps.actions.load();

      fetchLocalizationsData();

      event.target.value = '';

      dispatch(addMessage(new Message('ImportTranslatesSuccess', 'success')) as never);
    },
    [dispatch, tableProps, fetchLocalizationsData, exporting]
  );

  const handleChoseExportTextsFile = React.useCallback(() => {
    textsRef.current?.click();
  }, []);

  const handleImportTexts = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      if (exporting) return;

      const file = event.target.files?.[0];

      if (!file) return;

      setImporting(true);

      const result: unknown = await dispatch(importTexts(file) as never);

      setImporting(false);

      if (result instanceof Error) {
        dispatch(addMessage(new Message('ImportTranslatesError', 'error')) as never);
        return;
      }

      tableProps.actions.load();

      event.target.value = '';

      dispatch(addMessage(new Message('ImportTranslatesSuccess', 'success')) as never);
    },
    [dispatch, tableProps, exporting]
  );

  React.useEffect(() => {
    fetchLocalizationsData();
  }, [fetchLocalizationsData]);

  const tableData = tableProps?.data?.map(({ key, ...rest }) => {
    return { value: key, ...rest };
  });

  return (
    <LeftSidebarLayout
      location={location}
      loading={loadingProp || tableProps.loading}
      title={t(title as string)}
    >
      <Content>
        <div className={classes.root}>
          <DataTable
            {...tableProps}
            data={tableData}
            CustomToolbar={() => (
              <>
                {(tableProps.rowsSelected || []).length ? (
                  <Tooltip title={t('ExportTexts')}>
                    <IconButton onClick={handleExportTexts}>
                      {exporting ? <CircularProgress size={20} /> : <ExplicitIcon />}
                    </IconButton>
                  </Tooltip>
                ) : null}

                <ColorButton
                  variant="contained"
                  color="primary"
                  onClick={() => setOpen(true)}
                  startIcon={<AddIcon />}
                >
                  {t('AddLanguage')}
                </ColorButton>

                <ColorButton
                  variant="contained"
                  color="primary"
                  onClick={() => setOpenRecord(true)}
                  startIcon={<AddIcon />}
                >
                  {t('AddTranslation')}
                </ColorButton>

                <ColorButton
                  variant="contained"
                  color="primary"
                  onClick={handleChoseExportTextsFile}
                  startIcon={
                    importing ? (
                      <CircularProgress size={20} />
                    ) : (
                      <img src={DownloadIcon} alt="DownloadIcon" />
                    )
                  }
                >
                  {t('Import')}
                </ColorButton>

                <input
                  ref={textsRef}
                  type="file"
                  accept=".bpmn, application/bpmn"
                  onChange={handleImportTexts}
                  hidden={true}
                  multiple={false}
                />
              </>
            )}
            darkTheme={true}
            columns={[
              {
                id: 'value',
                name: t('KeyName')
              },
              ...langCodes.map((el) => ({
                id: el.code,
                name: el.code.toUpperCase(),
                selector: (row: LocalizationRecord) => (row.translations as Record<string, unknown>)?.[el.code]
              })),
              {
                id: 'actions',
                padding: 'checkbox',
                width: 40,
                disableClick: true,
                name: t('Actions'),
                render: (_: unknown, row: LocalizationRecord) => (
                  <div style={{ display: 'flex' }} key={row?.id as string}>
                    <Tooltip title={t('Update')}>
                      <IconButton onClick={() => handleOpenRecord(row)}>
                        {opening === row?.value ? <CircularProgress size={20} /> : <EditIcon />}
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t('Delete')}>
                      <IconButton
                        onClick={() => {
                          setDeleting({
                            type: 'translation',
                            value: row
                          });
                        }}
                      >
                        <ClearIcon />
                      </IconButton>
                    </Tooltip>
                  </div>
                )
              }
            ]}
            checkable={true}
            controls={{
              pagination: true,
              toolbar: true,
              search: true,
              header: true,
              refresh: true,
              switchView: false,
              customizateColumns: false,
              bottomPagination: true
            }}
          />

          <Dialog
            open={exportDialog}
            onClose={() => setExportDialog(false)}
            fullWidth={true}
            maxWidth="sm"
            scroll="body"
          >
            <DialogTitle>{t('ExportDialogTitle')}</DialogTitle>
            <DialogContent>
              <FormGroup>
                {langCodes.map((item) => (
                  <FormControlLabel
                    key={item.code}
                    control={
                      <Checkbox
                        classes={{
                          checked: classes.checkbox
                        }}
                      />
                    }
                    label={item.code}
                    checked={chosenCodes.includes(item.code)}
                    onChange={(event) => {
                      if ((event.target as HTMLInputElement).checked) {
                        setChosenCodes([...chosenCodes, item.code]);
                      } else {
                        setChosenCodes(chosenCodes.filter((code) => code !== item.code));
                      }
                    }}
                  />
                ))}
              </FormGroup>
            </DialogContent>
            <DialogActions className={classes.dialogActions}>
              <Button onClick={() => setExportDialog(false)}>{t('Cancel')}</Button>
              <Button
                color="primary"
                variant="contained"
                onClick={handleExportLanguage}
                startIcon={
                  exporting ? <CircularProgress style={{ color: '#000' }} size={20} /> : null
                }
              >
                {t('Export')}
              </Button>
            </DialogActions>
          </Dialog>

          <Dialog open={open} onClose={() => setOpen(false)} fullWidth={true} maxWidth="sm" scroll="body">
            <DialogTitle>{t('DialogTitle')}</DialogTitle>
            <DialogContent>
              <div className={classes.langsList}>
                <List>
                  {langCodes.map((item) => (
                    <ListItem key={item.code}>
                      <ListItemIcon>
                        <LanguageIcon />
                      </ListItemIcon>
                      <ListItemText primary={item.code} />
                      <IconButton onClick={() => setDeleting({ type: 'language', value: item })}>
                        <ClearIcon />
                      </IconButton>
                    </ListItem>
                  ))}
                </List>
              </div>

              <SchemaForm
                value={langCode}
                errors={errors}
                schema={schemaLangCode}
                onChange={handleChangeAdapter(langCode, setLangCode as never, true)}
              />
              <div className={classes.addActions}>
                <Button color="primary" variant="contained" onClick={handleCreateLocalization}>
                  {t('Save')}
                </Button>
              </div>
            </DialogContent>
            <DialogActions className={classes.dialogActions}>
              <ColorButton
                variant="contained"
                color="primary"
                onClick={handleOpenExport}
                startIcon={<img src={ExportIcon} alt="DownloadIcon" />}
              >
                {t('ExportDialogTitle')}
              </ColorButton>

              <ColorButton
                variant="contained"
                color="primary"
                onClick={handleChoseExportLangFile}
                startIcon={
                  importing ? (
                    <CircularProgress size={20} />
                  ) : (
                    <img src={DownloadIcon} alt="DownloadIcon" />
                  )
                }
              >
                {t('Import')}
              </ColorButton>

              <input
                ref={languagesRef}
                type="file"
                accept=".bpmn, application/bpmn"
                onChange={handleImportLanguages}
                hidden={true}
                multiple={false}
              />

              <Button onClick={() => setOpen(false)}>{t('Close')}</Button>
            </DialogActions>
            <ProgressLine loading={exporting} />
          </Dialog>

          <Dialog
            open={openRecord}
            onClose={() => {
              setOpenRecord(false);
              setRecord({});
            }}
            fullWidth={true}
            scroll="body"
            maxWidth="sm"
          >
            <DialogTitle>
              {t(!record?.createdAt ? 'DialogRecordTitleAdd' : 'DialogRecordTitle')}
            </DialogTitle>
            <DialogContent>
              <SchemaForm
                value={record}
                errors={errors}
                schema={schemaRecord}
                onChange={handleChangeAdapter(record, handleChangeRecord as never, true)}
              />
              <ProgressLine loading={updating || !langCodes.length} />
            </DialogContent>
            <DialogActions className={classes.dialogActions}>
              <Button
                onClick={() => {
                  setOpenRecord(false);
                  setRecord({});
                }}
              >
                {t('Cancel')}
              </Button>
              <Button color="primary" variant="contained" onClick={handleCreateTranslation}>
                {t('Save')}
              </Button>
            </DialogActions>
          </Dialog>

          <ConfirmDialog
            open={!!(deleting && deleting.value)}
            darkTheme={true}
            title={t('DeletePrompt')}
            description={t('DeletePromptDescription', {
              deleting: (deleting && (deleting.value?.value || deleting.value?.code)) as string
            })}
            loading={loading}
            handleClose={() => setDeleting(false)}
            handleConfirm={() => {
              handleDeleteItem();
            }}
          />
        </div>
      </Content>
    </LeftSidebarLayout>
  );
};

export default asModulePage(TranslationsPage as never);
