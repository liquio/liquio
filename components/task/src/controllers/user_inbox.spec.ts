import { UserInboxEntity } from '../entities/user_inbox';
import { UserInboxController } from './user_inbox';

const mockLog = jest.fn();
const mockModels = {
  document: { findById: jest.fn() },
  documentSignature: { getByDocumentId: jest.fn() },
  documentAttachment: { getByDocumentId: jest.fn() },
};

jest.mock('../lib/context', () => ({
  ...jest.requireActual('../lib/context'),
  getLog: () => ({ save: mockLog }),
  getModels: () => mockModels,
}));

const USER = 'user-1';
const token = (fileId: string) => `token:${fileId}:${USER}`;

const inbox = (documentId: string, meta: Record<string, unknown> = {}) =>
  new UserInboxEntity({
    id: `inbox-${documentId}`,
    userId: USER,
    documentId,
    name: documentId,
    number: 'N-1',
    isRead: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    meta,
  });

const cachedMeta = (fileId: string, extra: Record<string, unknown> = {}) => ({
  fileId,
  fileType: 'image/png',
  signature: { signer: 'stored' },
  hasP7sSignature: false,
  generatedAttachments: [],
  ...extra,
});

describe('UserInboxController', () => {
  let controller: any;
  let responseData: jest.SpyInstance;
  let responseError: jest.SpyInstance;
  let documents: Record<string, { id: string; fileId: string | null; fileType: string }>;
  let attachments: Record<string, { documentId: string; link: string; isGenerated: boolean }[]>;
  let p7sFiles: string[];
  let requestedFileIds: string[];
  let getByUserId: jest.Mock;
  let getP7sMetadata: jest.Mock;
  let setMeta: jest.Mock;

  beforeEach(() => {
    jest.resetAllMocks();
    documents = {};
    attachments = {};
    p7sFiles = [];
    requestedFileIds = [];
    mockModels.document.findById.mockImplementation(async (id: string) => documents[id]);
    mockModels.documentSignature.getByDocumentId.mockResolvedValue([]);
    mockModels.documentAttachment.getByDocumentId.mockImplementation(async (id: string) => attachments[id] ?? []);

    getByUserId = jest.fn();
    setMeta = jest.fn().mockResolvedValue(undefined);
    // The real provider empties the array it is given.
    getP7sMetadata = jest.fn(async (fileIds: string[]) => {
      const ids = fileIds.splice(0);
      requestedFileIds.push(...ids);
      return ids.filter((id) => p7sFiles.includes(id)).map((id) => ({ file_id: id }));
    });

    controller = Object.create(UserInboxController.prototype);
    controller.userInboxModel = { getByUserId, setMeta };
    controller.storageService = { provider: { getP7sMetadata } };
    controller.eds = { getSignatureInfo: jest.fn().mockResolvedValue({ signer: 'S' }) };
    controller.downloadToken = {
      generate: (fileId: string, userId: string) => {
        if (!fileId) throw new Error('fileId and userId are required to generate download token.');
        return `token:${fileId}:${userId}`;
      },
    };
    responseData = jest.spyOn(controller, 'responseData').mockImplementation(() => undefined);
    responseError = jest.spyOn(controller, 'responseError').mockImplementation(() => undefined);
  });

  const addDocument = (id: string, fileId: string | null = `file-${id}`, fileType = `type/${id}`) => {
    documents[id] = { id, fileId, fileType };
  };

  const getAll = async (page: UserInboxEntity[]) => {
    getByUserId.mockResolvedValue({ data: page, pagination: { total: page.length } });
    await controller.getAll({ query: {}, authUserInfo: { userId: USER } }, {});
    // Lets a rejected background cache write settle.
    await new Promise((resolve) => setImmediate(resolve));
  };

  const listed = () => {
    expect(responseError).not.toHaveBeenCalled();
    expect(responseData).toHaveBeenCalledTimes(1);
    return responseData.mock.calls[0][1].data;
  };

  const savedMeta = () => Object.fromEntries(setMeta.mock.calls.map(([id, meta]) => [id, meta]));

  describe('getAll', () => {
    it('gives an uncached inbox its P7S flag when a cached inbox precedes it', async () => {
      addDocument('x');
      p7sFiles = ['file-x'];

      await getAll([inbox('c', cachedMeta('file-c')), inbox('x')]);

      const [cached, x] = listed();
      expect(x.hasP7sSignature).toBe(true);
      expect(cached).toMatchObject({ fileType: 'image/png', hasP7sSignature: false, signature: { signer: 'stored' } });
    });

    it('does not move a P7S flag to another uncached inbox after a cached one', async () => {
      addDocument('x');
      addDocument('y');
      p7sFiles = ['file-y'];

      await getAll([inbox('c', cachedMeta('file-c')), inbox('x'), inbox('y')]);

      const [, x, y] = listed();
      expect([x.hasP7sSignature, y.hasP7sSignature]).toEqual([false, true]);
      expect(savedMeta()['inbox-x'].hasP7sSignature).toBe(false);
      expect(savedMeta()['inbox-y'].hasP7sSignature).toBe(true);
      expect(getP7sMetadata).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['followed by a cached one', () => inbox('y', cachedMeta('file-y', { fileType: 'type/y' }))],
      [
        'followed by an uncached one',
        () => {
          addDocument('y');
          return inbox('y');
        },
      ],
    ])('gives each inbox its own file info when an uncached inbox is %s', async (_name, second) => {
      addDocument('x');
      p7sFiles = ['file-x'];

      await getAll([inbox('x'), second()]);

      const [x, y] = listed();
      expect(x).toMatchObject({ fileType: 'type/x', hasP7sSignature: true, downloadToken: token('file-x') });
      expect(y).toMatchObject({ fileType: 'type/y', hasP7sSignature: false, downloadToken: token('file-y') });
    });

    it('returns stored values without lookups when all inboxes are cached', async () => {
      const attachment = { link: 'link-a', hasP7sSignature: true };

      await getAll([
        inbox('a', cachedMeta('file-a', { hasP7sSignature: true, generatedAttachments: [attachment] })),
        inbox('b', cachedMeta('file-b')),
      ]);

      const [a, b] = listed();
      expect(a).toMatchObject({ fileType: 'image/png', hasP7sSignature: true, downloadToken: token('file-a') });
      expect(a.generatedAttachments).toEqual([{ link: 'link-a', hasP7sSignature: true, downloadToken: token('link-a') }]);
      expect(b).toMatchObject({ hasP7sSignature: false, signature: { signer: 'stored' }, generatedAttachments: [] });
      expect(mockModels.document.findById).not.toHaveBeenCalled();
      expect(getP7sMetadata).not.toHaveBeenCalled();
      expect(setMeta).not.toHaveBeenCalled();
    });

    it('looks up a missing stored P7S flag by the cached file without rewriting the meta', async () => {
      p7sFiles = ['file-a'];

      await getAll([
        inbox('a', cachedMeta('file-a', { hasP7sSignature: undefined })),
        inbox('b', cachedMeta('file-b', { hasP7sSignature: undefined })),
      ]);

      expect(listed().map((v) => v.hasP7sSignature)).toEqual([true, false]);
      expect(setMeta).not.toHaveBeenCalled();
    });

    it('keeps listing when a document is missing', async () => {
      addDocument('x');
      p7sFiles = ['file-x'];

      await getAll([inbox('gone'), inbox('x')]);

      const [gone, x] = listed();
      expect(gone).toMatchObject({ id: 'inbox-gone', name: 'gone', meta: {}, hasP7sSignature: false, generatedAttachments: [] });
      for (const field of ['fileType', 'signature', 'downloadToken', 'metaToSave']) {
        expect(gone).not.toHaveProperty(field);
      }
      expect(x).toMatchObject({ fileType: 'type/x', hasP7sSignature: true, downloadToken: token('file-x') });
      expect(Object.keys(savedMeta())).toEqual(['inbox-x']);
      expect(requestedFileIds).toEqual(['file-x']);
    });

    it.each([
      ['an empty meta', {}],
      ['a partly filled meta', { fileType: 'image/png', fileId: 'stale', hasP7sSignature: true, signature: { signer: 'stored' } }],
    ])('hides the file info of a document without a file, with %s', async (_name, meta) => {
      addDocument('empty', '');
      attachments.empty = [{ documentId: 'empty', link: 'link-empty', isGenerated: true }];
      addDocument('x');

      await getAll([inbox('empty', meta), inbox('x')]);

      const [empty] = listed();
      expect(empty).toMatchObject({ meta, hasP7sSignature: false, generatedAttachments: [] });
      for (const field of ['fileType', 'signature', 'downloadToken', 'metaToSave']) {
        expect(empty).not.toHaveProperty(field);
      }
      expect(Object.keys(savedMeta())).toEqual(['inbox-x']);
      expect(requestedFileIds).toEqual(['file-x']);
    });

    it('lists the inboxes and logs once when the meta cannot be saved', async () => {
      addDocument('x');
      p7sFiles = ['file-x'];
      mockModels.documentSignature.getByDocumentId.mockResolvedValue([{ documentId: 'x', signature: JSON.stringify(['sig']) }]);
      setMeta.mockRejectedValue(new Error('write failed'));

      await getAll([inbox('x')]);

      expect(listed()[0]).toMatchObject({ fileType: 'type/x', hasP7sSignature: true, signature: { signer: 'S' }, downloadToken: token('file-x') });
      expect(mockLog.mock.calls.filter(([type]) => type === 'user-inbox-set-meta-error')).toEqual([
        ['user-inbox-set-meta-error', { id: 'inbox-x', error: 'write failed' }, 'warn'],
      ]);
    });

    it('fails with the original error when the document query fails', async () => {
      const error = new Error('connection lost');
      mockModels.document.findById.mockRejectedValue(error);

      await getAll([inbox('x')]);

      expect(responseError).toHaveBeenCalledWith({}, error);
      expect(responseData).not.toHaveBeenCalled();
      expect(mockLog).toHaveBeenCalledWith(
        'user-inbox-controller|get-all|prepare-error',
        expect.objectContaining({ error: 'Error: connection lost' }),
        'error',
      );
    });

    it('flags and signs each generated attachment without saving its token', async () => {
      addDocument('x');
      attachments.x = [
        { documentId: 'x', link: 'link-1', isGenerated: true },
        { documentId: 'x', link: 'link-2', isGenerated: true },
        { documentId: 'x', link: 'uploaded', isGenerated: false },
      ];
      p7sFiles = ['link-2'];

      await getAll([inbox('c', cachedMeta('file-c')), inbox('x')]);

      const [, x] = listed();
      expect(x.hasP7sSignature).toBe(false);
      expect(x.generatedAttachments).toEqual([
        expect.objectContaining({ link: 'link-1', hasP7sSignature: false, downloadToken: token('link-1') }),
        expect.objectContaining({ link: 'link-2', hasP7sSignature: true, downloadToken: token('link-2') }),
      ]);
      const saved = savedMeta()['inbox-x'].generatedAttachments;
      expect(saved.map((v) => v.link)).toEqual(['link-1', 'link-2']);
      expect(saved.every((v) => v.downloadToken === undefined)).toBe(true);
    });
  });
});
