import React from 'react';
import { translate } from 'react-translate';
import Handlebars from 'handlebars';
import useRS from 'radioactive-state';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Tooltip,
  Typography,
} from '@mui/material';

import { addQueueListener, createQueue, pendingJobsCount, removeQueueListeners } from 'helpers/queueFactory';
import { print } from 'html-to-printer';
import dotToPath from 'helpers/dotToPath';
import { formatUserName } from 'helpers/userName';
import withAuthorization from 'hooks/withAuthorization';

import htmlTemplatePath from 'application/modules/users/pages/UserProcessesList/variables/report_template.htm';
import moment from 'moment';

const DATETIME_FORMAT = 'DD.MM.YYYY HH:mm:ss';

const processQueue = createQueue({ autostart: true, concurrency: 1 });

interface LogRow {
  createdAt: string;
  ip: string[];
  [key: string]: unknown;
}

interface ExportReportState {
  loading: boolean;
  canceled: boolean;
  rendering: boolean;
  openEmptyFiltersDialog: boolean;
  total: number;
  process: number;
  results: LogRow[];
}

const initialState: ExportReportState = {
  loading: false,
  canceled: false,
  rendering: false,
  openEmptyFiltersDialog: false,
  total: 0,
  process: 0,
  results: [],
};

interface ExportReportProps {
  t: (key: string, params?: Record<string, string>) => string;
  actions: { loadAllDataRequests: (params: { rowsPerPage: number }) => Array<() => Promise<unknown>> };
  filters: Record<string, unknown>;
  count?: number;
  columns: { id: string }[];
  hiddenColumns: string[];
  userInfo: { name?: string };
}

const ExportReport = ({
  t,
  actions,
  filters,
  count,
  columns,
  hiddenColumns,
  userInfo,
}: ExportReportProps) => {
  const state = useRS(initialState);

  React.useEffect(() => {
    addQueueListener(processQueue, 'end', async () => {
      if (state.canceled) {
        state.loading = false;
      } else {
        state.rendering = true;

        const htmlTemplateRequest = await fetch(htmlTemplatePath);
        const htmlTemplate = await htmlTemplateRequest.text();

        // set to the interface language when the translations are loaded
        const lang = document.documentElement.lang || 'en';
        const texts = {
          title: t('ReportTitle'),
          heading: t('ReportTitle').toLocaleUpperCase(lang),
          // the print library fills in the page numbers
          page: t('ReportPage', { page: '{{page}}', pages: '{{pages}}' }),
          date: t('ReportDate'),
          filters: t('ReportFilters'),
          count: t('ReportCount'),
          action: t('ReportAction'),
          actionTime: t('ReportActionTime'),
          userName: t('ReportUserName'),
          userId: t('ReportUserId'),
          documentId: t('ReportDocumentId'),
          ip: t('ReportIp'),
        };

        const result = Handlebars.compile(htmlTemplate)({
          lang,
          texts,
          logs: state.results.map(({ createdAt, ...log }) => ({
            ...log,
            createdAt: moment(createdAt).format(DATETIME_FORMAT),
            ip: log.ip.filter((ip) => ip !== '127.0.0.1').join('; '),
          })),
          filters: dotToPath(filters),
          count,
          now: moment().format(DATETIME_FORMAT),
          showColumns: columns.reduce((acc, { id: columnId }) => {
            if (hiddenColumns.includes(columnId)) {
              return acc;
            }
            return { ...acc, [columnId]: true };
          }, {} as Record<string, boolean>),
          exporter: formatUserName(userInfo.name as string),
        });

        const tds = document.getElementsByTagName('td');
        const borders: string[] = [];

        for (let i = 0; i < tds.length; i++) {
          borders[i] = tds[i].style.borderBottom;
          tds[i].style.borderBottom = 'none';
        }

        print(result);

        for (let i = 0; i < tds.length; i++) {
          tds[i].style.borderBottom = borders[i];
        }

        state.rendering = false;
        state.loading = false;

        // const win = window.open();
        // win.document.body.innerHTML = result;
        // win.document.close();

        // win.focus();
        // win.print();
        // // win.document.body.innerHTML = '';
        // // win.close();
      }
    });

    addQueueListener(processQueue, 'success', ({ detail }) => {
      state.process = state.total - pendingJobsCount(processQueue) + 1;

      if (detail.result[0] === undefined || detail.result[0] === null) return;

      state.results = ([] as LogRow[]).concat(state.results, detail.result[0] as LogRow);
    });

    return () => {
      removeQueueListeners(processQueue, 'end');
      removeQueueListeners(processQueue, 'success');
    };
  });

  const exportReport = async () => {
    if (state.loading) {
      return;
    }

    if (!Object.keys(filters).length) {
      state.openEmptyFiltersDialog = true;
      return;
    }

    state.results = [];
    state.process = 0;
    state.rendering = false;
    state.canceled = false;
    state.loading = true;

    const requests = actions.loadAllDataRequests({ rowsPerPage: 100 });
    state.total = requests.length;
    requests.forEach((request) => processQueue.push(request));
  };

  const stopExporting = () => {
    state.canceled = true;
    processQueue.end();
  };

  return (
    <>
      <Tooltip title={t('ExportReportToPdf')}>
        <div>
          <IconButton
            onClick={exportReport}
            disabled={state.loading || !count}
            size="large"
          >
            <PictureAsPdfIcon />
          </IconButton>
        </div>
      </Tooltip>

      <Dialog
        open={state.openEmptyFiltersDialog}
        onClose={() => {
          state.openEmptyFiltersDialog = false;
        }}
      >
        <DialogTitle>{t('EmptyFiltersTitle')}</DialogTitle>
        <DialogContent>
          <Typography>{t('EmptyFilters')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            color="primary"
            onClick={() => {
              state.openEmptyFiltersDialog = false;
            }}
          >
            {t('Ok')}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={state.loading} fullWidth={true} maxWidth="sm">
        <DialogTitle>{t('Loading')}</DialogTitle>
        <DialogContent>
          <LinearProgress
            variant={state.rendering ? 'indeterminate' : 'determinate'}
            value={(100 * state.process) / state.total}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={stopExporting} disabled={state.rendering}>
            {t('Cancel')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

const authorized = withAuthorization(ExportReport as never);
export default translate('UserProcessesListPage')(authorized as never) as unknown as React.ComponentType<
  Record<string, unknown>
>;
