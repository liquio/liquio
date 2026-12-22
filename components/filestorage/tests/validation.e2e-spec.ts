import { FileModel } from '../src/models/file';
import { TestApp, TEST_AUTH_HEADER } from './test-app';

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

type Method = 'get' | 'post' | 'put' | 'delete' | 'head';

describe('Request validation', () => {
  const ctx = TestApp.use();

  const send = (method: Method, url: string, body?: object) => {
    const request = ctx.app.request()[method](url).set('Authorization', TEST_AUTH_HEADER);
    return body ? request.send(body) : request;
  };

  const upload = async () => {
    const response = await ctx.app
      .request()
      .post('/files')
      .query({ name: 'a.txt', container_id: 1 })
      .set('Authorization', TEST_AUTH_HEADER)
      .set('Content-Type', 'text/plain')
      .send('content')
      .expect(200);
    return response.body.data.id as string;
  };

  it.each<[Method, string, object | undefined, string]>([
    ['get', '/test/ping_with_auth?health_check=1', undefined, 'health_check'],
    ['get', '/test/file_provider?count_object=1', undefined, 'count_object'],
    ['get', '/containers?offset=abc', undefined, 'offset'],
    ['get', '/containers?limit=-1', undefined, 'limit'],
    ['get', '/containers?limit=10abc', undefined, 'limit'],
    ['get', '/containers?offset=1&offset=2', undefined, 'offset'],
    ['get', '/containers?parent_id=x', undefined, 'parent_id'],
    ['get', '/containers/abc', undefined, 'id'],
    ['post', '/containers', {}, 'name'],
    ['put', '/containers/abc', {}, 'id'],
    ['put', '/containers/1', { parentId: 'x' }, 'parentId'],
    ['get', '/files?container_id=x', undefined, 'container_id'],
    ['get', '/files?name=a&name=b', undefined, 'name'],
    ['post', '/files?container_id=1', undefined, 'name'],
    ['post', '/files?name=a', undefined, 'container_id'],
    ['post', '/files?name=a&container_id=1&with_preview=1', undefined, 'with_preview'],
    ['post', '/files/uploadArchive?container_id=x', undefined, 'container_id'],
    ['get', '/files/abc', undefined, 'id'],
    ['get', '/files/abc/info', undefined, 'id'],
    ['get', '/files/abc/preview', undefined, 'id'],
    ['post', '/files/abc/copy', undefined, 'id'],
    ['get', `/files/${UUID}/p7s?as_file=1`, undefined, 'as_file'],
    ['put', `/files/${UUID}`, { name: 1 }, 'name'],
    ['get', '/files/a,b/zip', undefined, 'ids'],
    ['post', '/files/asicmanifest', {}, 'filesIds'],
    ['post', '/files/asicmanifest?container_id=x', { filesIds: [] }, 'container_id'],
    ['post', '/files/asic', { manifestFileId: 'x', filesIds: [UUID] }, 'manifestFileId'],
    ['post', '/files/asice', { manifestFileId: UUID }, 'filesIds'],
    ['post', '/files/asics', {}, 'fileId'],
    ['get', '/signatures?file_id=x', undefined, 'file_id'],
    ['get', '/signatures/abc', undefined, 'id'],
    ['post', '/signatures', { fileId: UUID, signature: 'a', certificate: 'a' }, 'signedData'],
    ['put', '/signatures/abc', {}, 'id'],
    ['get', '/p7s_signatures/abc/info', undefined, 'fileId'],
    ['get', '/p7s_signatures/abc', undefined, 'id'],
    ['post', '/p7s_signatures', { fileId: UUID }, 'p7s'],
    ['put', `/p7s_signatures/${UUID}`, { meta: [] }, 'meta'],
  ])('answers 400 to %s %s', async (method, url, body, path) => {
    const response = await send(method, url, body).expect(400);

    expect(response.body.error.message).toEqual(expect.any(String));
    expect(response.body.details).toEqual([{ path, message: response.body.error.message }]);
  });

  it.each(['/containers/abc', '/files/abc', '/signatures/abc', '/signatures/file/abc', '/p7s_signatures/abc', '/p7s_signatures/file/abc'])(
    'keeps the delete message for %s',
    async (url) => {
      const response = await send('delete', url).expect(400);

      expect(response.body.error.message).toBe('Can not delete.');
      expect(response.body.details).toHaveLength(1);
    },
  );

  it('answers 400 to a malformed ID list on HEAD', async () => {
    await send('head', '/files/a,b/p7s_metadata').expect(400);
  });

  it('answers 401 before validating', async () => {
    await ctx.app.request().get('/files/abc').expect(401);
    await ctx.app.request().post('/files').expect(401);
  });

  it('does not echo rejected values', async () => {
    const meta = Buffer.from('secret-meta').toString('base64');

    const rejectedMeta = await send('post', `/files/uploadArchive?meta=${meta}`).expect(400);
    const rejectedId = await send('get', '/files/secret-id').expect(400);

    expect(rejectedMeta.text).not.toContain('secret');
    expect(rejectedMeta.text).not.toContain(meta);
    expect(rejectedId.text).not.toContain('secret-id');
  });

  it('accepts requests shaped like the callers send them', async () => {
    const id = await upload();

    await send('get', `/signatures?file_id=${id}&limit=1000`).expect(200);
    await send('get', `/files/${id}/p7s?as_file=false&as_base64=false`).expect(404);
    await send('get', '/files?container_id=&name=').expect(200);
    await send('head', `/files/${id},,${UUID}/p7s_metadata`).expect(200);
    await send('post', '/files/asicmanifest', { filesIds: [id], dataObject: null }).expect(200);
  });

  describe('POST /files/asicmanifest limit', () => {
    it.each([
      ['distinct', Array.from({ length: 101 }, (_, index) => `00000000-0000-0000-0000-${String(index).padStart(12, '0')}`)],
      ['repeated', Array<string>(101).fill(UUID)],
    ])('rejects 101 %s IDs before reading files', async (_name, filesIds) => {
      const find = jest.spyOn(FileModel.prototype, 'findWithoutDataById');

      const response = await send('post', '/files/asicmanifest', { filesIds }).expect(400);

      expect(response.body.error.message).toBe('Too many files. Max 100.');
      expect(find).not.toHaveBeenCalled();
      find.mockRestore();
    });

    it('accepts 100 entries', async () => {
      const id = await upload();

      await send('post', '/files/asicmanifest', { filesIds: Array<string>(100).fill(id) }).expect(200);
    });
  });
});
