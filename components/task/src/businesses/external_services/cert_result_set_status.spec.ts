import { certResultSetStatus } from './cert_result_set_status';
import { setAppContext, resetAppContext } from '../../lib/context';

jest.mock('../../lib/message_bus', () => ({
  publishOrLog: jest.fn(),
  DESTINATION_MANAGER: 'manager',
}));

describe('certResultSetStatus', () => {
  const uploadFileFromStream = jest.fn();
  const addDocumentFile = jest.fn();

  beforeEach(() => {
    uploadFileFromStream.mockResolvedValue({ id: 'file-id' });
    setAppContext({
      log: { save: jest.fn() } as any,
      models: {
        document: {
          getByExternalId: jest.fn().mockResolvedValue({ id: 'source-document-id', data: { calculated: { taskTemplateIdToReceiveStatus: 7 } } }),
          addDocumentFile,
          setStatusFinal: jest.fn(),
        },
        task: {
          findByDocumentId: jest.fn().mockResolvedValue({ workflowId: 'workflow-id' }),
          findDocumentByWorkflowIdAndTaskTemplateIds: jest.fn().mockResolvedValue({ task: { id: 'task-id' }, document: { id: 'document-id' } }),
        },
        workflow: { setNumber: jest.fn() },
      } as any,
      businesses: {
        document: { updateByExternalService: jest.fn() },
        task: { setStatusFinished: jest.fn() },
        userInbox: { sendToInboxesIfNeedIt: jest.fn() },
      } as any,
    });
  });

  afterEach(() => {
    resetAppContext();
  });

  it('uploads the certificate and attaches it under an English file name', async () => {
    const fileName = 'Extract from the territorial community register.pdf';
    const host = {
      eds: { getSignatureInfo: jest.fn().mockResolvedValue({ content: Buffer.from('cGRm') }) },
      storageService: { provider: { uploadFileFromStream } },
    };

    await certResultSetStatus.call(host, {
      externalServiceUser: 'service-user',
      requestId: 'request-id',
      parsedResultData: { P7S: 'signed', certNum: 'cert-1' },
    });

    expect(uploadFileFromStream).toHaveBeenCalledWith(expect.anything(), fileName, undefined, 'application/pdf', 3);
    expect(addDocumentFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: 'file-id', fileName }));
  });
});
