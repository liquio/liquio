import crypto from 'node:crypto';

import { Pkcs7EdsProvider } from './pkcs7';
import { setAppContext, resetAppContext } from '../../context';

describe('Pkcs7EdsProvider.getSignatureInfo', () => {
  beforeEach(() => {
    setAppContext({ log: { save: jest.fn() } as any });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetAppContext();
  });

  it('extracts short numeric serialNumber as signer DRFO', async () => {
    const provider = new Pkcs7EdsProvider({});

    jest.spyOn(provider, '_callSignTool').mockResolvedValue({
      subject: {
        serialNumber: '1000',
        commonName: 'Test User',
      },
      issuer: {},
      serial: 'cert-serial',
      signTime: '2026-05-14T14:08:46.322Z',
      content: Buffer.from('signed-content').toString('base64'),
      pem: 'mock-pem',
    });

    const signature = `MII${'A'.repeat(120)}`;
    const info = await provider.getSignatureInfo(signature);

    expect(info).toBeTruthy();
    expect(info.signer.ipn.DRFO).toBe('1000');
    expect(info.signer.ipn.EDRPOU).toBeNull();
  });

  it('extracts non-numeric personIdentifier as signer DRFO', async () => {
    const provider = new Pkcs7EdsProvider({});

    jest.spyOn(provider, '_callSignTool').mockResolvedValue({
      subject: {
        personIdentifier: 'TESTIDENTIFIER01',
      },
      issuer: {},
      serial: 'cert-serial',
      signTime: '2026-05-14T14:08:46.322Z',
      content: Buffer.from('signed-content').toString('base64'),
      pem: 'mock-pem',
    });

    const signature = `MII${'A'.repeat(120)}`;
    const info = await provider.getSignatureInfo(signature);

    expect(info).toBeTruthy();
    expect(info.signer.ipn.DRFO).toBe('TESTIDENTIFIER01');
    expect(info.signer.ipn.EDRPOU).toBeNull();
  });

  it('extracts both DRFO and EDRPOU from serialNumber pair', async () => {
    const provider = new Pkcs7EdsProvider({});

    jest.spyOn(provider, '_callSignTool').mockResolvedValue({
      subject: {
        serialNumber: '1234567890-87654321',
      },
      issuer: {},
      serial: 'cert-serial',
      signTime: '2026-05-14T14:08:46.322Z',
      content: Buffer.from('signed-content').toString('base64'),
      pem: 'mock-pem',
    });

    const signature = `MII${'A'.repeat(120)}`;
    const info = await provider.getSignatureInfo(signature);

    expect(info).toBeTruthy();
    expect(info.signer.ipn.DRFO).toBe('1234567890');
    expect(info.signer.ipn.EDRPOU).toBe('87654321');
  });
});

describe('Pkcs7EdsProvider.hashData', () => {
  let provider: Pkcs7EdsProvider;

  beforeEach(() => {
    setAppContext({ log: { save: jest.fn() } as any });
    provider = new Pkcs7EdsProvider({});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetAppContext();
  });

  it('encodes a string as utf-8 base64', async () => {
    const callSignTool = jest.spyOn(provider, '_callSignTool').mockResolvedValue('digest');

    expect(await provider.hashData('hello')).toBe('digest');
    expect(callSignTool).toHaveBeenCalledWith('/x509/hash-data', { data: 'aGVsbG8=', isReturnAsBase64: true });
  });

  it('encodes a buffer as base64', async () => {
    const callSignTool = jest.spyOn(provider, '_callSignTool').mockResolvedValue('digest');

    await provider.hashData(Buffer.from('hello'));

    expect(callSignTool).toHaveBeenCalledWith('/x509/hash-data', { data: 'aGVsbG8=', isReturnAsBase64: true });
  });

  it('encodes a non-ascii string as utf-8', async () => {
    const callSignTool = jest.spyOn(provider, '_callSignTool').mockResolvedValue('digest');

    await provider.hashData('привіт');

    expect(callSignTool).toHaveBeenCalledWith('/x509/hash-data', {
      data: Buffer.from('привіт', 'utf8').toString('base64'),
      isReturnAsBase64: true,
    });
  });

  it('decodes the base64 reply when a buffer is requested', async () => {
    const digest = crypto.createHash('sha256').update('hello').digest();
    const callSignTool = jest.spyOn(provider, '_callSignTool').mockResolvedValue(digest.toString('base64'));

    expect(await provider.hashData(Buffer.from('hello'), false)).toEqual(digest);
    expect(callSignTool).toHaveBeenCalledWith('/x509/hash-data', { data: 'aGVsbG8=', isReturnAsBase64: true });
  });

  it.each([123, undefined, {}])('rejects invalid data %p without calling the sign tool', async (data) => {
    const callSignTool = jest.spyOn(provider, '_callSignTool');

    // Cast to pass a value the signature forbids.
    await expect(provider.hashData(data as string)).rejects.toThrow('Pkcs7EdsProvider.hashData: invalid data type, expected Buffer or string');
    expect(callSignTool).not.toHaveBeenCalled();
  });

  it('falls back to the same local digest for an empty reply', async () => {
    jest.spyOn(provider, '_callSignTool').mockResolvedValue('');

    expect(await provider.hashData('hello')).toBe(crypto.createHash('sha256').update('hello').digest('base64'));
  });

  it('propagates sign tool errors', async () => {
    const error = new Error('sign-tool failed');
    jest.spyOn(provider, '_callSignTool').mockRejectedValue(error);

    await expect(provider.hashData('hello')).rejects.toBe(error);
  });
});
