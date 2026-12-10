import React from 'react';
import { List, RowComponentProps } from 'react-window';
import { useInfiniteLoader } from 'react-window-infinite-loader';
import { makeStyles } from '@mui/styles';
import ProgressLine from 'components/Preloader/ProgressLine';
import theme from 'theme';
import MobileDetect from 'mobile-detect';

const useStyles = makeStyles(() => ({
  refWrapper: {
    overflow: 'hidden',
  },
}));

const md = new MobileDetect(window.navigator.userAgent);
const isMobile = !!md.mobile();

const LISTBOX_PADDING = 6;
const FULL_WIDTH = 640;
const LINE_HEIGHT = isMobile ? 16 : 20;
const UPPERCASE_INFLUENCE = 16;

interface RowProps {
  items: React.ReactElement<{ style?: React.CSSProperties }>[];
  offsets: number[];
}

// MUI keyboard navigation scrolls by option.offsetTop, which ignores transforms, so rows are positioned by `top`.
const renderRow = ({ index, style, items, offsets }: RowComponentProps<RowProps>) =>
  React.cloneElement(items[index], {
    style: {
      ...style,
      transform: 'none',
      top: offsets[index] + LISTBOX_PADDING,
    },
  });

export const getTextWidth = (text: string | number, font?: string): number => {
  const canvas =
    (getTextWidth as unknown as { canvas?: HTMLCanvasElement }).canvas ||
    ((getTextWidth as unknown as { canvas?: HTMLCanvasElement }).canvas = document.createElement('canvas'));
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  context.font = font as string;
  (context as unknown as { letterSpacing: string }).letterSpacing = '0.5px';
  const metrics = context.measureText(text as string);
  return metrics.width;
};

export const getFont = (): string => {
  try {
    return (theme as unknown as { typography?: { fontFamily?: string } })?.typography?.fontFamily as string;
  } catch {
    return 'Roboto';
  }
};

const measureTextLines = (text: unknown, width: number, font: string, lineHeight = LINE_HEIGHT): number => {
  let container = document.getElementById('hiddenTextMeasure');

  if (!container) {
    container = document.createElement('div');
    container.id = 'hiddenTextMeasure';
    document.body.appendChild(container);
  }

  Object.assign(container.style, {
    width: `${width}px`,
    font,
    fontSize: '16px',
    fontWeight: '400',
    letterSpacing: '0.5px',
    lineHeight: `${lineHeight}px`,
    whiteSpace: 'pre-wrap',
    wordWrap: 'break-word',
    wordBreak: 'break-word',
    position: 'fixed',
    top: '-9999px',
    left: '-9999px',
    visibility: 'hidden',
    padding: '0',
    margin: '0',
    boxSizing: 'border-box',
    zIndex: -1,
    pointerEvents: 'none',
  });

  container.innerText = typeof text === 'string' ? text : String(text);

  const height = container.offsetHeight;
  return Math.max(1, Math.ceil(height / lineHeight));
};

interface ListboxComponentProps {
  children: React.ReactNode;
  style?: React.CSSProperties;
  hasNextPage?: boolean;
  isLoading?: boolean;
  containerWidth?: number;
}

const ListboxComponent = React.forwardRef<HTMLDivElement, ListboxComponentProps>((props, ref) => {
  const {
    children,
    hasNextPage,
    isLoading,
    containerWidth,
    style,
    ...other
  } = props;

  const classes = useStyles();

  const itemData = React.useMemo(() => React.Children.toArray(children) as RowProps['items'], [children]);
  const itemCount = itemData.length;

  const itemSize = 40;

  const rowHeights = React.useMemo(() => {
    const itemWidth = (containerWidth || FULL_WIDTH) - UPPERCASE_INFLUENCE;
    const font = `400 16px ${getFont()}`;

    return itemData.map((child) => {
      const lineCount = measureTextLines(
        (child.props as { children?: unknown }).children,
        itemWidth,
        font,
        LINE_HEIGHT,
      );

      if (lineCount < 3) return itemSize;

      if (lineCount >= 6) return itemSize + 7 * LINE_HEIGHT + LISTBOX_PADDING;

      return itemSize + lineCount * LINE_HEIGHT;
    });
  }, [itemData, containerWidth]);

  const offsets = React.useMemo(() => {
    let sum = 0;
    return rowHeights.map((h) => {
      const offset = sum;
      sum += h;
      return offset;
    });
  }, [rowHeights]);

  const rowProps = React.useMemo<RowProps>(() => ({ items: itemData, offsets }), [itemData, offsets]);

  const rowHeight = React.useCallback((index: number) => rowHeights[index], [rowHeights]);

  const getHeight = (): number => {
    if (itemCount > 8) return 8 * itemSize;
    return rowHeights.reduce((a, b) => a + b, 0);
  };

  const isRowLoaded = (index: number) => !hasNextPage || index < itemCount;

  const onRowsRendered = useInfiniteLoader({
    isRowLoaded,
    loadMoreRows: () => Promise.resolve(),
    rowCount: itemCount,
  });

  return (
    <div ref={ref} className={classes.refWrapper}>
      <List
        {...other}
        onRowsRendered={onRowsRendered}
        rowComponent={renderRow}
        rowProps={rowProps}
        rowCount={itemCount}
        rowHeight={rowHeight}
        overscanCount={5}
        style={{ height: getHeight() + 2 * LISTBOX_PADDING, width: '100%', maxHeight: '40vh', ...style }}
      />
      <ProgressLine
        loading={isLoading}
        style={{ position: 'relative', top: -2 }}
      />
      <div
        id="hiddenTextMeasure"
        style={{
          position: 'fixed',
          top: '-9999px',
          left: '-9999px',
          width: '0',
          height: '0',
          overflow: 'hidden',
          visibility: 'hidden',
          pointerEvents: 'none',
          zIndex: -1,
        }}
      />
    </div>
  );
});

export default ListboxComponent;
