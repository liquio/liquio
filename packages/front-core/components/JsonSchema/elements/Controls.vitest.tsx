import { screen } from '@testing-library/react';
import type React from 'react';
import type { ReactNode } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import NumberElement from './NumberElement';
import IntegerElement from './IntegerElement';
import Select from './Select';
import Toggle from './Toggle';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: { environment: 'test' } }),
  loadConfig: async () => ({}),
}));
vi.mock('react-translate', () => ({
  useTranslate: () => (key: string) => key,
  translate: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} t={(key: string) => key} />
  ),
}));
vi.mock('../components/ElementContainer', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

describe('control accessible names', () => {
  beforeAll(() => {
    HTMLCanvasElement.prototype.getContext = (() => ({
      measureText: () => ({ width: 10 }),
    })) as never;
  });

  it('names the number input by its label', () => {
    renderWithTheme(
      <NumberElement schema={{}} path={['step', 'weight']} description="Weight" value="" onChange={vi.fn()} />,
    );
    expect(screen.getByRole('textbox', { name: /Weight/ })).toBeInTheDocument();
  });

  it('names the integer input by its label', () => {
    renderWithTheme(
      <IntegerElement schema={{}} path={['step', 'qty']} description="Quantity" value={1} onChange={vi.fn()} />,
    );
    expect(screen.getByRole('spinbutton', { name: /Quantity/ })).toBeInTheDocument();
  });

  it('names the select by its label', () => {
    renderWithTheme(
      <Select
        path={['step', 'country']}
        description="Country"
        value=""
        options={[{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('combobox', { name: /Country/ })).toBeInTheDocument();
  });

  it('names the toggle by its description, else the generic title', () => {
    const { unmount } = renderWithTheme(
      <Toggle path={['step', 'ok']} description="Confirmed" value={false} onChange={vi.fn()} />,
    );
    expect(screen.getByRole('checkbox', { name: 'Confirmed' })).toBeInTheDocument();
    unmount();
    renderWithTheme(<Toggle path={['step', 'ok']} value={false} onChange={vi.fn()} />);
    expect(screen.getByRole('checkbox')).toHaveAccessibleName(/ToggleSwitchTitle/);
  });
});
