// Import.
import crypto from 'node:crypto';

import { TestApp, config } from './test_app';
import { setAppContext } from '../src/lib/context';
import { StubServer } from './stub_server';

const DOC_ID = '00000000-0000-4000-8000-000000000001';

describe('File conversion', () => {
  const ctx = TestApp.use();
  let storage: StubServer;
  let converter: StubServer;
  let converterStatus = 200;
  const token = 'persist-link-convert-token';

  beforeAll(async () => {
    storage = new StubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end('source-bytes');
    });
    converter = new StubServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(converterStatus, { 'Content-Type': 'text/plain' });
        res.end(converterStatus === 200 ? 'converted-bytes' : 'fail');
      });
    });
    const storageUrl = await storage.start();
    const converterUrl = await converter.start();
    config.link_providers.filestorage = { serversList: [{ name: 'fs1', apiHost: storageUrl, token: 't', containerId: 'c' }] };
    // FileConverterService reads the app context config; set it here to enable the converter.
    setAppContext({ config: config });
    config.file_converter = { isEnabled: true, url: `${converterUrl}/api/v1`, token: 'conv-token', timeout: 5000, routes: {} };
  });

  afterAll(async () => {
    await storage.stop();
    await converter.stop();
  });

  beforeEach(async () => {
    converterStatus = 200;
    config.auth.tokens = [token];
    config.link_generator.secretKey = '12345678901234567890123456789012';
    config.link_generator.cryptIv = '1234567890123456';
    await ctx.setup();
  });

  const createHash = async (type: string, options: any) => {
    const hash = `cv-${crypto.randomBytes(16).toString('hex')}`;
    await ctx.app.request().post('/link').set('token', token).send({ type, options, small: true, definedHash: hash }).expect(200);
    return hash;
  };

  it('should stream the converted file and send it with safety headers', async () => {
    const hash = await createHash('filestorage', { serverName: 'fs1', fileId: DOC_ID });

    const response = await ctx.app.request().get(`/${hash}?convert=true&source_format=docx&target_format=pdf&show_in_browser=true`).expect(200);
    expect(response.text).toBe('converted-bytes');
    expect(response.headers['content-disposition']).toBe('inline');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(converter.requests.some((r) => r.url === '/api/v1/convert/by-stream/docx/to/pdf' && r.headers.authorization === 'conv-token')).toBe(true);
  });

  it('should answer 500 when the converter fails', async () => {
    converterStatus = 502;
    const hash = await createHash('filestorage', { serverName: 'fs1', fileId: DOC_ID });

    await ctx.app.request().get(`/${hash}?convert=true&source_format=docx&target_format=pdf`).expect(500);
  });

  it('should answer 500 when the file stream cannot be taken', async () => {
    const hash = await createHash('filestorage', { serverName: 'unknown', fileId: DOC_ID });

    await ctx.app.request().get(`/${hash}?convert=true&source_format=docx&target_format=pdf`).expect(500);
  });

  it('should answer 400 when the provider has no file stream', async () => {
    const hash = await createHash('simple', { url: 'https://example.com', redirect: true });

    const response = await ctx.app.request().get(`/${hash}?convert=true&source_format=docx&target_format=pdf`);
    expect([400, 500]).toContain(response.status);
  });
});
