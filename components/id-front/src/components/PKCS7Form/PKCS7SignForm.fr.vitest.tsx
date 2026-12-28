import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent } from '@testing-library/react';
import forge from 'node-forge';

import renderWithTranslations from '../../testHelpers/renderWithTranslations';
import fr from 'variables/translations/fr-FR';
import PKCS7SignForm from './PKCS7SignForm';

vi.mock('actions/auth', () => ({ handlePKCS7Auth: vi.fn() }));
vi.mock('actions/eds', () => ({ requestSignData: vi.fn() }));

const PASSWORD = 'secret';
const INVALID_FILE = 'Type de fichier invalide. Veuillez sélectionner un fichier de certificat P12 ou PFX valide.';

// Throwaway fixtures: a PKCS#12 with only a private key, and one with only a certificate.
let keyOnly: Uint8Array;
let certOnly: Uint8Array;

const toBytes = (asn1: forge.asn1.Asn1) => Uint8Array.from(forge.asn1.toDer(asn1).getBytes(), (c) => c.charCodeAt(0));

beforeAll(() => {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const options = { algorithm: '3des' as const, generateLocalKeyId: false };
  keyOnly = toBytes(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [], PASSWORD, options));
  // The forge types require a key; the library accepts `null` and writes a file without one.
  certOnly = toBytes(forge.pkcs12.toPkcs12Asn1(null as unknown as forge.pki.rsa.PrivateKey, [cert], PASSWORD, options));
});

const renderForm = () => renderWithTranslations(<PKCS7SignForm setId={(name: string) => `x-${name}`} />, fr);

describe('PKCS7SignForm in French', () => {
  it('has French texts and labels only', () => {
    const { container } = renderForm();
    const labels = Array.from(container.querySelectorAll('[aria-label]'), (node) => node.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Téléchargez le fichier depuis votre support ou glissez-déposez-le ici',
      'Sélectionnez le fichier de sécurité depuis votre appareil',
      'Afficher ou masquer le mot de passe',
    ]);
    expect(container.textContent).toContain('ou faites glisser le fichier ici');
    expect(container.textContent).toContain('Mot de passe');
    expect(container.textContent).toContain('Continuer');
    expect(container.textContent).not.toMatch(/SignForm\.|password|file|Continue\b|Sign\b/i);
  });

  it.each([
    ['certificate', () => keyOnly, 'No certificate found in P12 file'],
    ['private key', () => certOnly, 'No private key found in P12 file'],
  ])('shows a French error for a file with no %s', async (_name, bytes, reason) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { container, getByRole, findByText, queryByText } = renderForm();
    await act(async () => {
      fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
        target: { files: [new File([bytes() as BlobPart], 'key.p12')] },
      });
    });
    fireEvent.change(container.querySelector('input#x-password') as HTMLInputElement, { target: { value: PASSWORD } });
    await act(async () => {
      fireEvent.click(getByRole('button', { name: 'Continuer' }));
    });
    expect(await findByText(INVALID_FILE)).toBeInTheDocument();
    expect(queryByText(reason)).toBeNull();
    expect(logged).toHaveBeenCalledWith('Signing Error:', expect.objectContaining({ message: reason }));
  });
});
