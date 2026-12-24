import { describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';

import renderWithTranslations from '../../../testHelpers/renderWithTranslations';
import fr from 'variables/translations/fr-FR';
import CredentialMethod from './CredentialMethod';

vi.mock('actions/auth', () => ({ handleLoginByPassword: vi.fn(), handleLoginByLdap: vi.fn(), handleChangePassword: vi.fn() }));

describe('pages/Login/CredentialMethod in French', () => {
  it('labels the password button in both states', () => {
    const { getByRole } = renderWithTranslations(<CredentialMethod onClose={vi.fn()} additionalProps={true} />, fr);
    fireEvent.click(getByRole('button', { name: 'Afficher le mot de passe' }));
    fireEvent.click(getByRole('button', { name: 'Masquer le mot de passe' }));
    expect(getByRole('button', { name: 'Afficher le mot de passe' })).toBeInTheDocument();
    expect(getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
  });
});
