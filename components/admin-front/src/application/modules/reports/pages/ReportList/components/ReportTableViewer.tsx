import React from 'react';
import { useTranslate } from 'react-translate';
import { useResizeDetector } from 'react-resize-detector';
import { DataSheetGrid, keyColumn, textColumn } from 'react-datasheet-grid';

import EmptyPage from 'components/EmptyPage';

import 'react-datasheet-grid/dist/style.css';

interface ReportField {
  name: string;
}

interface ReportTableViewerProps {
  reportData?: [unknown, { fields?: ReportField[]; rows?: unknown[] } | undefined];
}

const ReportTableViewer = ({ reportData: [, { fields, rows } = {}] = [undefined, undefined] }: ReportTableViewerProps) => {
  const t = useTranslate('ReportListPage');
  const [height, setHeigh] = React.useState<number>();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const columns = React.useMemo(
    () =>
      Array.isArray(fields) &&
      fields.map(({ name }) => ({
        ...keyColumn(name, textColumn),
        title: name,
      })),
    [fields],
  );

  const onResize = React.useCallback(() => {
    if (!containerRef.current) {
      return;
    }

    setHeigh(containerRef.current.clientHeight);
  }, []);

  useResizeDetector({ handleHeight: true, targetRef: containerRef, onResize });

  if (!columns || !Array.isArray(rows)) {
    return <EmptyPage title={t('NoReportData')} description="" />;
  }

  return (
    <div ref={containerRef} style={{ height: '100%', width: '100%' }}>
      <DataSheetGrid
        lockRows={true}
        value={rows as never}
        columns={columns as never}
        height={height}
        disableExpandSelection={true}
      />
    </div>
  );
};

export default ReportTableViewer;
