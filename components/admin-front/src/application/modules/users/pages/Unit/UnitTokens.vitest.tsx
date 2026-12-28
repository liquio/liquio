import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import Unit from './index';

const { userInfo, userUnits, units } = vi.hoisted(() => ({
  userInfo: {},
  userUnits: [] as unknown[],
  units: { u1: { id: 'u1', name: 'Unit', members: [] } } as Record<string, unknown>
}));

vi.mock('react-redux', () => ({
  connect: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component
      {...props}
      unitActions={{ requestUnit: async () => ({}), getFavoritesById: async () => ({}) }}
      actualUnitList={units}
      originUnitList={units}
      userInfo={userInfo}
      userUnits={userUnits}
    />
  )
}));
vi.mock('store', () => ({ history: { replace: vi.fn() } }));
vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: {} }), loadConfig: async () => ({}) }));
vi.mock('services/dataTable/connect', () => ({ default: () => (Component: unknown) => Component }));
vi.mock('application/endPoints/unitListControl', () => ({ default: {} }));
vi.mock('application/actions/units', () => ({ requestUnit: vi.fn(), updateUnitData: vi.fn(), saveUnit: vi.fn() }));
vi.mock('actions/units', () => ({
  addUnitHeads: vi.fn(),
  deleteUnitHeads: vi.fn(),
  addUnitMembers: vi.fn(),
  deleteUnitMembers: vi.fn()
}));
vi.mock('actions/error', () => ({ addMessage: vi.fn() }));
vi.mock('actions/favorites', () => ({ addFavorites: vi.fn(), deleteFavorites: vi.fn(), getFavoritesById: vi.fn() }));
vi.mock('components/JsonSchema', () => ({
  SchemaForm: ({ schema }: { schema: { description?: string } }) => <h1>{schema.description}</h1>,
  validateData: () => [],
  handleChangeAdapter: () => () => undefined
}));
vi.mock('components/JsonSchema/elements/StringElement', () => ({ default: () => null }));
vi.mock('components/ConfirmDialog', () => ({ default: () => null }));
vi.mock('components/ChipTabs', () => ({
  default: ({ onChange }: { onChange: (event: unknown, index: number) => void }) => (
    <button onClick={() => onChange(null, 4)}>tokens tab</button>
  )
}));
vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));
vi.mock('helpers/checkAccess', () => ({ default: (check: Record<string, unknown>) => !check.userHasUnit }));
vi.mock('./components/UsersPart', () => ({ default: () => null }));
vi.mock('./components/UnitList', () => ({ default: () => null }));
vi.mock('./components/InterfacePart', () => ({ default: () => null }));
vi.mock('./components/BlocksAccess', () => ({ default: () => null }));

describe('unit tokens field', () => {
  it.each([
    ['en', 'Tokens'],
    ['uk', 'Токени']
  ] as const)('has a label in %s', async (language, expected) => {
    renderWithTheme(
      <TranslatorProvider translations={language === 'en' ? enGB : ukUA}>
        <Unit match={{ params: { unitId: 'u1' } }} location={{}} title="unit" />
      </TranslatorProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'tokens tab' }));

    expect(screen.getByRole('heading')).toHaveTextContent(expected);
  });
});
