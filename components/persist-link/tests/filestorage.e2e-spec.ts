// Import.
import crypto from 'node:crypto';

import { TestApp, config } from './test_app';
import { StubServer } from './stub_server';

const BOOM_ID = '00000000-0000-4000-8000-000000000001';
const HTML_ID = '00000000-0000-4000-8000-000000000002';
const PDF_ID = '00000000-0000-4000-8000-000000000003';
const P7S_ID = '00000000-0000-4000-8000-000000000004';

describe('Filestorage link provider', () => {
  const ctx = TestApp.use();
  let stub: StubServer;
  const token = 'persist-link-fs-token';
  const pdfBytes = Buffer.from('%PDF-1.4 fake');

  beforeAll(async () => {
    stub = new StubServer((req, res) => {
      const url = req.url || '';
      if (url.startsWith(`/files/${BOOM_ID}`)) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end('{"error":"boom"}');
      }
      if (url.startsWith(`/files/${HTML_ID}`)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': 'inline; filename="a.html"' });
        return res.end('<script>alert(1)</script>');
      }
      if (url.startsWith(`/files/${PDF_ID}`)) {
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="a.pdf"' });
        return res.end(pdfBytes);
      }
      if (url.startsWith(`/files/${P7S_ID}`)) {
        res.writeHead(200, { 'Content-Type': 'application/pkcs7-signature' });
        return res.end('p7s');
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"error":"not found"}');
    });
    const apiHost = await stub.start();
    config.link_providers.filestorage = {
      serversList: [{ name: 'fs1', apiHost, token: 'downstream-token', containerId: 'c1' }],
      addContentDispositionHeader: true,
    };
  });

  afterAll(async () => {
    await stub.stop();
  });

  beforeEach(async () => {
    config.auth.tokens = [token];
    config.link_generator.secretKey = '12345678901234567890123456789012';
    config.link_generator.cryptIv = '1234567890123456';
    await ctx.setup();
  });

  const create = (options: any, extra: any = {}) =>
    ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({ type: 'filestorage', options, small: true, definedHash: `fs-${crypto.randomBytes(16).toString('hex')}`, ...extra });

  const createHash = async (options: any) => {
    const hash = `fs-${crypto.randomBytes(16).toString('hex')}`;
    await ctx.app.request().post('/link').set('token', token).send({ type: 'filestorage', options, small: true, definedHash: hash }).expect(200);
    return hash;
  };

  it('should reject filestorage link with invalid options', async () => {
    await create({ serverName: 'fs1' }).expect(400);
    await create({ serverName: 1, fileId: 'x' }).expect(400);
  });

  it('should stream an allowed file with safety headers and forward the downstream token', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: PDF_ID });

    const response = await ctx.app.request().get(`/${hash}`).expect(200);
    expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toMatch(/^attachment/);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['accept-ranges']).toBe('bytes');
    expect(Buffer.from(response.body).toString()).toBe(pdfBytes.toString());
    expect(stub.requests.some((r) => r.url === `/files/${PDF_ID}` && r.headers.token === 'downstream-token')).toBe(true);
  });

  it('should show an allowed file inline when show_in_browser is set', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: PDF_ID });

    const response = await ctx.app.request().get(`/${hash}?show_in_browser=true`).expect(200);
    expect(response.headers['content-disposition']).toMatch(/^inline/);
  });

  it('should never render a non-allowlisted content type inline', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: HTML_ID });

    const response = await ctx.app.request().get(`/${hash}?show_in_browser=true`).expect(200);
    expect(response.headers['content-disposition']).toMatch(/^attachment/);
  });

  it('should request the p7s endpoint when isP7s is set', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: P7S_ID, isP7s: true });

    await ctx.app.request().get(`/${hash}`).expect(200);
    expect(stub.requests.some((r) => r.url === `/files/${P7S_ID}/p7s?as_file=true`)).toBe(true);
  });

  it('should answer 404 for an unknown filestorage server', async () => {
    const hash = await createHash({ serverName: 'unknown', fileId: PDF_ID });

    await ctx.app.request().get(`/${hash}`).expect(404);
  });

  it('should pass the downstream error status through', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: BOOM_ID });

    const response = await ctx.app.request().get(`/${hash}`);
    expect(response.status).toBeGreaterThanOrEqual(500);
  });

  it('should answer 404 for an unknown hash or malformed link', async () => {
    await ctx.app.request().get('/does-not-exist').expect(404);
  });

  it('should require source and target formats to convert', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: PDF_ID });

    await ctx.app.request().get(`/${hash}?convert=true`).expect(400);
  });

  it('should fail conversion when the converter is disabled', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: PDF_ID });

    const response = await ctx.app.request().get(`/${hash}?convert=true&source_format=docx&target_format=pdf`);
    expect(response.status).toBe(500);
  });

  it('should return a provider error for /:hash/template', async () => {
    const hash = await createHash({ serverName: 'fs1', fileId: PDF_ID });

    const response = await ctx.app.request().get(`/${hash}/template`);
    expect(response.status).toBeGreaterThanOrEqual(400);
  });
});
