import { describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { legacy_createStore as createStore } from 'redux';

import renderWithTranslations from '../../testHelpers/renderWithTranslations';
import reducers from 'reducers';
import App from 'containers/App';
import TwoFactorAuthPage from 'pages/TwoFactorAuth';
import { checkSMSCode } from 'actions/auth';

// Renders pages with the real English file (the default of `renderWithTranslations`).
vi.mock('actions/auth', () => ({ getAuth: vi.fn(() => new Promise(() => undefined)), checkSMSCode: vi.fn(), checkTotpCode: vi.fn() }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {}, BACKEND_URL: '#api' }) }));

const withStore = (element: React.ReactElement, store = createStore(reducers)) =>
  renderWithTranslations(
    <Provider store={store}>
      <MemoryRouter>{element}</MemoryRouter>
    </Provider>,
  );

describe('English sign-in texts', () => {
  it('two-factor page by SMS shows its title, subtitle, code label, button and both errors', async () => {
    vi.mocked(checkSMSCode).mockResolvedValue({ success: false });
    const { getByText, getByRole, getByLabelText, findByText, container } = withStore(
      <TwoFactorAuthPage values={{ phone: '+000' }} />,
    );
    expect(getByText('SMS confirmation')).toBeInTheDocument();
    expect(getByText('An SMS has been sent to +000. Please enter the code from the SMS in the field below:')).toBeInTheDocument();
    expect(getByLabelText('Code')).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Confirm' }));
    expect(await findByText('Enter the confirmation code')).toBeInTheDocument();

    fireEvent.change(getByLabelText('Code'), { target: { value: '1' } });
    fireEvent.click(getByRole('button', { name: 'Confirm' }));
    expect(await findByText('The confirmation code is incorrect')).toBeInTheDocument();
    expect(container.textContent).not.toContain('TwoFactorAuthPage.');
  });

  it('two-factor page by app shows its title and subtitle', () => {
    const { getByText } = withStore(<TwoFactorAuthPage values={{ twoFactorType: 'totp' }} />);
    expect(getByText('Two-factor authentication')).toBeInTheDocument();
    expect(getByText('Enter the 6-digit code from the app in the field below')).toBeInTheDocument();
  });

  it('database error page shows its title and description', async () => {
    // A partial `auth` state is enough here; the reducer types require the whole of it.
    const store = createStore(reducers, { auth: { DBError: true } } as never);
    const { findByText } = withStore(<App />, store);
    // The page is loaded lazily, which can take longer than the default wait on a busy machine.
    expect(await findByText('No connection to server', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(await findByText('The database is temporarily unavailable. Please try again later.')).toBeInTheDocument();
  });
});
