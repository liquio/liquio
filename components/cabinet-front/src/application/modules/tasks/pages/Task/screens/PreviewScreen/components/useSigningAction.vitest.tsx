import { act, renderHook } from '@testing-library/react';
// @ts-expect-error the module has no type declarations
import createTranslator from 'react-translate/lib/createTranslator';
import { describe, expect, it, vi } from 'vitest';

import enGB from 'translation/en-GB';
import useSigningAction from './useSigningAction';

vi.mock('react-redux', () => ({ useDispatch: () => (action: unknown) => action }));
vi.mock('application/actions/task', () => {
  const resolved = (value: unknown) => () => Promise.resolve(value);
  return {
    getDataToEncrypt: resolved(null),
    saveEncryptedData: resolved(null),
    loadTaskDocument: resolved({ attachments: [] }),
    multisignCheck: resolved(null),
    signTaskDocument: resolved(null),
    signTaskDocumentP7S: resolved(null),
    rejectDocumentSigning: resolved(null),
    getTaskDocumentSignData: resolved(null),
    getTaskDocumentP7SSignData: resolved(null),
    getTaskDocumentAdditional: resolved([{ type: 'data', content: 'YWJj' }]),
    signTaskDocumentAdditional: resolved(null),
    informSigners: resolved(null),
    loadTask: resolved(null),
    signCheckAction: resolved(null)
  };
});
vi.mock('services/eds/helpers/signManifest', () => ({ default: vi.fn() }));
vi.mock('helpers/indexedDB', () => ({ default: {} }));
vi.mock('store', () => ({ default: { getState: () => ({}), dispatch: vi.fn() } }));

describe('signing without an encryption certificate', () => {
  it('fails with the translated text', async () => {
    const signer = { execute: vi.fn().mockResolvedValue(null) };
    const { result } = renderHook(() =>
      useSigningAction({
        t: createTranslator(enGB)('TaskPage'),
        setBusy: vi.fn(),
        handleFinish: vi.fn(),
        authInfo: {},
        template: { jsonSchema: {}, additionalDataToSign: true },
        task: { documentId: 'doc-1', signerUsers: [], document: { data: {}, signatures: [] } }
      })
    );

    await act(async () => {
      await expect(result.current.onSelectKey({}, signer, vi.fn(), {})).rejects.toThrow(
        enGB.TaskPage.NoEncryptionCertificate
      );
    });
    expect(signer.execute).toHaveBeenCalledWith('EnumOwnCertificates', 0);
  });
});
