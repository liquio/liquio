import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import Layout from './Layout';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: vi.fn()
}));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: {}
}));
vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Content: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const users = [
  { userId: 'u1', lastName: 'Sample', firstName: 'Alpha', email: 'alpha@example.com' },
  { ipn: '00000002', lastName: 'Sample', firstName: 'Beta', email: 'beta@example.com' }
];

const texts = enGB.UserListPage;

const renderPage = (data: unknown[]) => {
  const handleDelete = vi.fn().mockResolvedValue({});
  const load = vi.fn();
  renderWithTheme(
    <Provider store={createStore(() => ({ auth: { info: {}, userUnits: [] }, app: {} }))}>
      <TranslatorProvider translations={enGB as never}>
        <Layout
          data={data}
          search=""
          onSearchChange={vi.fn()}
          handleAddUnitUser={vi.fn()}
          handleDelete={handleDelete}
          unitId={1}
          setUnitId={vi.fn()}
          unitList={[{ id: 1, name: 'Unit' }]}
          title="title"
          load={load}
          loading={false}
          location={{}}
        />
      </TranslatorProvider>
    </Provider>
  );
  return { handleDelete, load };
};

const deleteButtons = () => screen.queryAllByRole('button', { name: texts.Delete });

describe('users page', () => {
  it('shows names, status and a delete button per row and deletes after confirmation', async () => {
    const { handleDelete, load } = renderPage(users);

    expect(screen.getByText('Sample Alpha')).toBeInTheDocument();
    expect(screen.getByText('Sample Beta')).toBeInTheDocument();
    expect(screen.getByText(texts.Active)).toBeInTheDocument();
    expect(screen.getByText(texts.UnActive)).toBeInTheDocument();
    expect(deleteButtons()).toHaveLength(2);

    fireEvent.click(deleteButtons()[1]);
    expect(handleDelete).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getAllByRole('button').filter((button) => button.closest('.MuiDialogActions-root'))[1]
    );

    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(handleDelete).toHaveBeenCalledTimes(1);
    expect(handleDelete).toHaveBeenCalledWith(users[1]);
  });

  it('shows the page and the button for adding a user when there are none', () => {
    renderPage([]);

    expect(screen.getByRole('button', { name: texts.AddUnitUser })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(deleteButtons()).toHaveLength(0);
  });
});
