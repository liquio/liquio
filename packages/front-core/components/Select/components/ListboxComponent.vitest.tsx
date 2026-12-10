import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ListboxComponent, { getFont, getTextWidth } from './ListboxComponent';

const ROW_HEIGHT = 40;
const LISTBOX_PADDING = 6;
const LINE_HEIGHT = 20;

let measuredHeight = 0;

const getOuter = (): HTMLElement => {
  const row = screen.getAllByRole('option')[0];
  return row.parentElement as HTMLElement;
};

const renderListbox = (props: Partial<React.ComponentProps<typeof ListboxComponent>> = {}, count = 3) =>
  render(
    <ListboxComponent {...props}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} role="option" aria-selected={false}>{`Option ${i}`}</li>
      ))}
    </ListboxComponent>
  );

beforeEach(() => {
  measuredHeight = 0;
  // jsdom has no layout, so the hidden measure element reports a height we control.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => measuredHeight);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ font: '', letterSpacing: '', measureText: (text: string | number) => ({ width: String(text).length * 7 }) }) as unknown as CanvasRenderingContext2D
  );
});

afterEach(() => {
  document.getElementById('hiddenTextMeasure')?.remove();
});

describe('ListboxComponent', () => {
  it('renders the given children as rows', () => {
    renderListbox({}, 3);
    expect(screen.getAllByRole('option').map((el) => el.textContent)).toEqual([
      'Option 0',
      'Option 1',
      'Option 2'
    ]);
  });

  it('renders nothing in the list for empty children', () => {
    renderListbox({}, 0);
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('offsets every row by the listbox padding', () => {
    renderListbox({}, 3);
    const rows = screen.getAllByRole('option');
    expect(rows.map((el) => el.style.top)).toEqual([
      `${LISTBOX_PADDING}px`,
      `${ROW_HEIGHT + LISTBOX_PADDING}px`,
      `${2 * ROW_HEIGHT + LISTBOX_PADDING}px`
    ]);
    // offsetTop (used by MUI keyboard scrolling) ignores transforms, so none may be applied.
    rows.forEach((el) => expect(el.style.transform).toBe('none'));
    rows.forEach((el) => {
      expect(el.style.position).toBe('absolute');
      expect(el.style.height).toBe(`${ROW_HEIGHT}px`);
    });
  });

  it('sizes the container to its rows plus padding', () => {
    renderListbox({}, 3);
    expect(getOuter().style.height).toBe(`${3 * ROW_HEIGHT + 2 * LISTBOX_PADDING}px`);
  });

  it('caps the container height at 8 rows when there are more than 8 options', () => {
    renderListbox({}, 20);
    expect(getOuter().style.height).toBe(`${8 * ROW_HEIGHT + 2 * LISTBOX_PADDING}px`);
  });

  it('does not cap the container at exactly 8 options', () => {
    renderListbox({}, 8);
    expect(getOuter().style.height).toBe(`${8 * ROW_HEIGHT + 2 * LISTBOX_PADDING}px`);
  });

  it('grows a row for text that wraps to 3-5 lines', () => {
    measuredHeight = 4 * LINE_HEIGHT;
    renderListbox({}, 1);
    const expected = ROW_HEIGHT + 4 * LINE_HEIGHT;
    expect(screen.getAllByRole('option')[0].style.height).toBe(`${expected}px`);
    expect(getOuter().style.height).toBe(`${expected + 2 * LISTBOX_PADDING}px`);
  });

  it('limits a row for text that wraps to 6 or more lines', () => {
    measuredHeight = 10 * LINE_HEIGHT;
    renderListbox({}, 1);
    const expected = ROW_HEIGHT + 7 * LINE_HEIGHT + LISTBOX_PADDING;
    expect(screen.getAllByRole('option')[0].style.height).toBe(`${expected}px`);
  });

  it('keeps the base row height for text that wraps to fewer than 3 lines', () => {
    measuredHeight = 2 * LINE_HEIGHT;
    renderListbox({}, 1);
    expect(screen.getAllByRole('option')[0].style.height).toBe(`${ROW_HEIGHT}px`);
  });

  it('forwards extra props to the outer list element', () => {
    render(
      <ListboxComponent {...({ 'data-testid': 'outer', 'aria-label': 'choices' } as object)}>
        <li role="option" aria-selected={false}>
          Only
        </li>
      </ListboxComponent>
    );
    const outer = screen.getByTestId('outer');
    expect(outer).toBe(getOuter());
    expect(outer.getAttribute('aria-label')).toBe('choices');
  });

  it('caps the list height with 40vh instead of the library 100% default', () => {
    renderListbox({}, 3);
    expect(getOuter().style.maxHeight).toBe('40vh');
  });

  it('lets the MUI listbox role override the default list role', () => {
    render(
      <ListboxComponent {...({ role: 'listbox' } as object)}>
        <li role="option" aria-selected={false}>
          Only
        </li>
      </ListboxComponent>
    );
    expect(getOuter().getAttribute('role')).toBe('listbox');
  });

  it('does not leak its own props to the DOM', () => {
    const { container } = renderListbox({ hasNextPage: true, isLoading: false, containerWidth: 300 }, 1);
    expect(container.innerHTML).not.toMatch(/hasNextPage|isLoading|containerWidth/i);
  });

  it('forwards the ref to the wrapper element', () => {
    const ref = React.createRef<HTMLDivElement>();
    const { container } = render(
      <ListboxComponent ref={ref}>
        <li role="option" aria-selected={false}>
          Only
        </li>
      </ListboxComponent>
    );
    expect(ref.current).toBe(container.firstElementChild);
  });

  it('shows the progress indicator only while loading', () => {
    const { rerender } = renderListbox({ isLoading: false }, 1);
    expect(screen.queryByRole('progressbar')).toBeNull();
    rerender(
      <ListboxComponent isLoading hasNextPage>
        <li role="option" aria-selected={false}>
          Option 0
        </li>
      </ListboxComponent>
    );
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('renders the hidden measure element', () => {
    renderListbox({}, 1);
    const hidden = document.getElementById('hiddenTextMeasure');
    expect(hidden).not.toBeNull();
    expect(hidden!.style.visibility).toBe('hidden');
    expect(hidden!.style.position).toBe('fixed');
  });

  it('updates rows when the children change', () => {
    const { rerender } = renderListbox({}, 2);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    rerender(
      <ListboxComponent>
        {[0, 1, 2, 3].map((i) => (
          <li key={i} role="option" aria-selected={false}>{`Option ${i}`}</li>
        ))}
      </ListboxComponent>
    );
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(getOuter().style.height).toBe(`${4 * ROW_HEIGHT + 2 * LISTBOX_PADDING}px`);
  });
});

describe('getTextWidth', () => {
  it('returns the measured width of the text', () => {
    expect(getTextWidth('abcd', '16px Roboto')).toBe(28);
  });

  it('accepts numbers', () => {
    expect(getTextWidth(12345)).toBe(35);
  });
});

describe('getFont', () => {
  it('returns the theme font family', () => {
    const font = getFont();
    expect(typeof font).toBe('string');
    expect(font.length).toBeGreaterThan(0);
  });
});
