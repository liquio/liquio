import { TestApp } from './test-app';
import { getBusinesses, getConfig, getMessageBus, getModels } from '../src/lib/context';
import { WORKFLOW_FIXTURES } from './fixtures';
import { allowBasicUser } from './helpers/scoping';

const ctx = TestApp.use();

describe('External services business', () => {
  const BODY = 'soapenv:Envelope.soapenv:Body.0';
  const CLAIM = `${BODY}.ext:claimStatus`;

  const business = () => getBusinesses().externalServices;
  const models = () => getModels();

  afterEach(async () => {
    jest.restoreAllMocks();
  });

  const claimBody = (claim: any) => ({ 'soapenv:Envelope': { 'soapenv:Body': [{ 'ext:claimStatus': [claim] }] } });

  describe('soap helpers', () => {
    it('maps namespaces of a request body', () => {
      const body = {
        'soapenv:Envelope': {
          $: { 'xmlns:s': 'urn:s', 'xmlns:h': 'urn:h', 's:other': 'x' },
          'soapenv:Body': [{ claimStatus: [{ workflowId: ['w'], 'h:item': [{ nested: ['n'] }] }], list: [{ a: ['1'] }] }],
        },
      };
      const mapped = business().mapBodyNamespaces(body);
      expect(mapped['soapenv:Envelope'].$['xmlns:ext']).toBe('ext');
      expect(JSON.stringify(mapped)).toContain('ext:claimStatus');
      expect(JSON.stringify(mapped)).toContain('xro:item');
      expect(business().mapChildNamespaces('text')).toBe('text');
    });

    it('prepares and clears an xml response', () => {
      const request = {
        'soapenv:Envelope': {
          $: { 'xmlns:iden': 'urn:iden' },
          'soapenv:Header': [{ 'xro:client': [{ 'id:xroadInstance': ['client-instance'], 'id:serviceVersion': ['1'] }], 'xro:service': [{}] }],
          'soapenv:Body': [{ 'ext:claimStatus': [{}] }],
        },
      };
      const ok = business().prepareObjectForXmlResponse(request, { id: 'w1' });
      expect(JSON.stringify(ok)).toContain('"ext:workflowId":"w1"');
      expect(JSON.stringify(ok)).toContain('"ext:requestReceiveStatus":"0"');
      expect(ok['soapenv:Envelope'].$['xmlns:id']).toBe('urn:iden');
      const fault = business().prepareObjectForXmlResponse(request, { id: 'w1' }, 5, 'details');
      expect(JSON.stringify(fault)).toContain('"ext:requestReceiveStatus":"1"');
      expect(JSON.stringify(business().prepareObjectForXmlResponse(request, { id: 'w1' }, 0, 'only details'))).toContain('only details');
      const cleared = business().clearXmlRequestObjectForResponse(request);
      expect(cleared['soapenv:Envelope']['soapenv:Body'][0]).toEqual({});
      const withBody = business().setXmlResponseBody(request, { plain: ['x'] });
      expect(JSON.stringify(withBody)).toContain('ext:plain');
    });

    it('reads values of a claim status body', () => {
      const body = claimBody({
        'ext:workflowId': ['wf-1|1700000000'],
        'ext:TypeService': ['type'],
        'ext:RequestId': ['req'],
        'ext:ServiceId': ['svc'],
        'ext:ServiceSt': ['st'],
        'ext:ArDate': ['ar'],
        'ext:LastFaultData': ['fault'],
        'ext:CeDate': ['ce'],
        'ext:ServiceDateRequest': ['dr'],
        'ext:ServiceDateAnswer': ['da'],
        'ext:serviceProcessingStatus': ['7'],
        'ext:serviceProcessingResult': ['result'],
        'ext:serviceProcessingFaultCode': [{ $: { nil: 'true' } }],
      });
      expect(business().fetchBodyWorkflowId(body)).toBe('wf-1|1700000000');
      expect(business().fetchWorkflowId(body)).toBe('wf-1');
      expect(business().fetchTimestamp(body)).toBe('1700000000');
      expect(business().fetchTypeService(body)).toBe('type');
      expect(business().fetchRequestId(body)).toBe('req');
      expect(business().fetchServiceId(body)).toBe('svc');
      expect(business().fetchServiceSt(body)).toBe('st');
      expect(business().fetchArDate(body)).toBe('ar');
      expect(business().fetchLastFaultData(body)).toBe('fault');
      expect(business().fetchCeDate(body)).toBe('ce');
      expect(business().fetchServiceDateRequest(body)).toBe('dr');
      expect(business().fetchServiceDateAnswer(body)).toBe('da');
      expect(business().fetchServiceProcessingStatus(body)).toBe(7);
      expect(business().fetchServiceProcessingResult(body)).toBe('result');
      expect(business().fetchServiceProcessingFaultCode(body)).toBeNull();
      const empty = {};
      expect(business().fetchWorkflowId(empty)).toBeUndefined();
      expect(business().fetchTimestamp(empty)).toBeUndefined();
      expect(business().fetchRequestId(empty)).toBeNull();
      expect(business().fetchServiceId(empty)).toBeNull();
      expect(business().fetchServiceProcessingResult(empty)).toBeNull();
      expect(CLAIM).toContain('claimStatus');
    });

    it('finds the status task template and the workflow', async () => {
      const config = getConfig();
      config.external_services = { ...config.external_services, trembitaStatusTaskTemplateIds: { 5: 77 } };
      expect(business().getTaskTemplateIdByWorkflowTemplateId(5)).toBe(77);
      jest.spyOn(models().workflow, 'findById').mockResolvedValue({ id: 'w' } as any);
      expect(await business().fetchWorkflowByWorkflowId('w')).toEqual({ id: 'w' });
    });
  });

  describe('certResultSetStatus', () => {
    const request = { externalServiceUser: 'ext-user', requestId: 'req-1', parsedResultData: { P7S: 'p7s', certNum: '42' } };
    const document = { id: 'doc-1', data: { calculated: { taskTemplateIdToReceiveStatus: 9 } } };
    const run = (extra: any = {}) => business().certResultSetStatus({ ...request, ...extra });

    const happy = () => {
      jest.spyOn(models().document, 'getByExternalId').mockResolvedValue(document as any);
      jest.spyOn(models().task, 'findByDocumentId').mockResolvedValue({ id: 't-src', workflowId: 'wf' } as any);
      jest
        .spyOn(models().task, 'findDocumentByWorkflowIdAndTaskTemplateIds')
        .mockResolvedValue({ task: { id: 't-target' }, document: { id: 'doc-target' } } as any);
      jest.spyOn(business().eds, 'getSignatureInfo').mockResolvedValue({ content: Buffer.from('%PDF').toString('base64') } as any);
      jest.spyOn(business().storageService.provider, 'uploadFileFromStream').mockResolvedValue({ id: 'cert-file' } as any);
      jest.spyOn(models().document, 'addDocumentFile').mockResolvedValue(undefined as any);
      jest.spyOn(getBusinesses().document, 'updateByExternalService').mockResolvedValue(undefined as any);
      jest.spyOn(models().workflow, 'setNumber').mockResolvedValue(undefined as any);
      jest.spyOn(getBusinesses().task, 'setStatusFinished').mockResolvedValue({ id: 't-target' } as any);
      jest.spyOn(getBusinesses().userInbox, 'sendToInboxesIfNeedIt').mockResolvedValue(undefined as any);
      jest.spyOn(models().document, 'setStatusFinal').mockResolvedValue(true as any);
      return jest.spyOn(getMessageBus() as any, 'publish').mockResolvedValue({ messageId: 'x' });
    };

    it('stores the certificate, finishes the task and notifies the queue', async () => {
      const publish = happy();
      await run();
      expect(publish).toHaveBeenCalledWith('manager', { workflowId: 'wf', taskId: 't-target' });
      expect(models().workflow.setNumber).toHaveBeenCalledWith('wf', '42');
    });

    it('rejects an unknown request, task, workflow or status template', async () => {
      happy();
      jest.spyOn(models().document, 'getByExternalId').mockResolvedValueOnce(undefined as any);
      await expect(run()).rejects.toThrow("Can't find document");
      jest.spyOn(models().task, 'findByDocumentId').mockResolvedValueOnce(undefined as any);
      await expect(run()).rejects.toThrow("Can't find task");
      jest.spyOn(models().task, 'findByDocumentId').mockResolvedValueOnce({ id: 't' } as any);
      await expect(run()).rejects.toThrow('Workflow not found');
      jest.spyOn(models().document, 'getByExternalId').mockResolvedValueOnce({ id: 'd', data: {} } as any);
      await expect(run()).rejects.toThrow('taskTemplateIdToReceiveStatus not found');
    });

    it('wraps failures of every step', async () => {
      happy();
      const find = jest.spyOn(models().task, 'findDocumentByWorkflowIdAndTaskTemplateIds');
      find.mockRejectedValueOnce(new Error('db down'));
      await expect(run()).rejects.toThrow('Task to update getting error');
      find.mockResolvedValueOnce({ task: {}, document: { id: 'd' } } as any);
      await expect(run()).rejects.toThrow('Task to update not found');
      find.mockResolvedValueOnce({ task: { id: 't' }, document: {} } as any);
      await expect(run()).rejects.toThrow('Document to update not found');
      jest.spyOn(business().eds, 'getSignatureInfo').mockResolvedValueOnce('not an object' as any);
      await expect(run()).rejects.toThrow("Can't get cert document signature info");
      jest.spyOn(business().storageService.provider, 'uploadFileFromStream').mockRejectedValueOnce(new Error('storage down'));
      await expect(run()).rejects.toThrow('storage down');
      jest.spyOn(models().document, 'addDocumentFile').mockRejectedValueOnce(new Error('db down'));
      await expect(run()).rejects.toThrow('db down');
      jest.spyOn(getBusinesses().document, 'updateByExternalService').mockRejectedValueOnce(new Error('bad data'));
      await expect(run()).rejects.toThrow('Cannot update document: bad data');
      jest.spyOn(models().workflow, 'setNumber').mockRejectedValueOnce(new Error('db down'));
      await expect(run()).rejects.toThrow('Cannot update workflow number');
      const failure: any = new Error('invalid');
      failure.details = [{ dataPath: '.a', message: 'wrong' }];
      jest.spyOn(getBusinesses().task, 'setStatusFinished').mockRejectedValueOnce(failure);
      await expect(run()).rejects.toThrow('Cannot commit task');
    });
  });
});

describe('External Services', () => {
  const token = 'Basic dGVzdDp0ZXN0IC1uCg==';

  allowBasicUser('test', ['POST /external-services/workflow/:workflow_id/task-template/:task_template_id']);

  beforeAll(async () => {
    getConfig().basic_auth.tokens.push(token);
    getConfig().system_task.allowedToUpdateDocumentAndCommit = [token];
    getConfig().system_task.tasksTemplateIds = ['31689003'];

    // Insert fixture data into the database
  });

  it('should be able to ping the server', async () => {
    await ctx.app
      .request()
      .get('/test/ping')
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({ data: { message: 'pong' } });
      });
  });

  it('should be able to update a document via REST call', async () => {
    const workflowId = WORKFLOW_FIXTURES[0].id;
    const taskTemplateId = 31689003;

    await ctx.app
      .request()
      .post(`/external-services/workflow/${workflowId}/task-template/${taskTemplateId}`)
      .set('Authorization', token)
      .set('Content-Type', 'application/json')
      .send({
        document: {
          status: 6,
          reason: 'Tests are conducted',
        },
      })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          data: {
            activityLog: [],
            cancellationTypeId: null,
            copyFrom: null,
            createdAt: '2024-05-13T11:17:30.408Z',
            createdBy: 'system',
            data: {},
            deleted: false,
            description: null,
            document: {
              asic: '{"asicmanifestFileId":null,"filesIds":[]}',
              calculatedGetters: [],
              cancellationTypeId: null,
              createdAt: '2024-05-13T11:17:30.432Z',
              createdBy: 'system',
              data: {
                reason: 'Tests are conducted',
                status: 6,
              },
              description: null,
              documentStateId: 1,
              documentTemplate: {
                accessJsonSchema: { inboxes: { workflowCreator: false }, workflowFiles: { workflowCreator: false } },
                additionalDataToSign: null,
                htmlTemplate: expect.any(String),
                id: 31689003,
                jsonSchema: {
                  calcTriggers: [],
                  checkActive: '(documentData) => { return true; }',
                  finalScreen: {
                    subtitle: 'Текст фінального екрану',
                    title: 'Заголовок фінального екрану',
                  },
                  pdfRequired: false,
                  properties: {},
                  signRequired: false,
                  title: 'Назва задачі',
                },
                name: 'Збереження статусу',
              },
              documentTemplateId: 31689003,
              externalId: null,
              fileId: null,
              fileName: null,
              fileType: null,
              fileSize: null,
              id: '6348ec00-111a-11ef-b95e-15b9ffbcc467',
              isFinal: false,
              number: null,
              ownerId: 'system',
              parentId: null,
              updatedAt: expect.any(String),
              updatedBy: 'test',
            },
            documentId: '6348ec00-111a-11ef-b95e-15b9ffbcc467',
            draftExpiredAt: null,
            dueDate: null,
            finished: true,
            finishedAt: expect.any(String),
            id: '63454280-111a-11ef-b95e-15b9ffbcc467',
            isCurrent: true,
            isEntry: false,
            isSystem: false,
            labels: [],
            meta: {
              commitRequestMeta: {},
              isRead: false,
            },
            name: null,
            observerUnits: [],
            onlyForHeads: false,
            performerUnits: [],
            performerUserNames: [],
            performerUsers: ['test'],
            performerUsersIpn: [],
            performerUsersEmail: [],
            requiredPerformerUnits: [],
            signerUserNames: [],
            signerUsers: [],
            tags: [],
            taskTemplateId: 31689003,
            updatedAt: expect.any(String),
            updatedBy: 'test',
            version: '1.0.203',
            workflow: {},
            workflowId: 'a26753f0-1119-11ef-b95e-15b9ffbcc467',
          },
        });
      });
  });

  it('should be able to update a document via SOAP call', async () => {
    const workflowId = WORKFLOW_FIXTURES[1].id;
    const taskTemplateId = 31689003;

    const xRoadInstance = 'SUBSYSTEM';
    const memberClass = 'GOV';
    const memberCode = '000000';
    const subsystemCode = 'SUBSYSTEM';
    const sourceCode = 'null';
    const applicationNumber = 'null';
    const applicationStatusCode = 'null';
    const changeDate = 'null';
    const reason = 'null';

    const soapRequest = `
      <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xroad="http://x-road.eu/xsd/xroad.xsd" xmlns:ext="ext">
        <soap:Header>
          <xroad:protocolVersion>4.0</xroad:protocolVersion>
          <xroad:id>unique-id</xroad:id>
          <xroad:userId>Basic dGVzdDp0ZXN0IC1uCg==</xroad:userId>
          <xroad:service>
            <xroad:xRoadInstance>${xRoadInstance}</xroad:xRoadInstance>
            <xroad:memberClass>${memberClass}</xroad:memberClass>
            <xroad:memberCode>${memberCode}</xroad:memberCode>
            <xroad:subsystemCode>${subsystemCode}</xroad:subsystemCode>
            <xroad:serviceCode>UpdateDocumentAndCommit</xroad:serviceCode>
          </xroad:service>
          <xroad:client>
            <xroad:xRoadInstance>${xRoadInstance}</xroad:xRoadInstance>
            <xroad:memberClass>${memberClass}</xroad:memberClass>
            <xroad:memberCode>${memberCode}</xroad:memberCode>
            <xroad:subsystemCode>${subsystemCode}</xroad:subsystemCode>
          </xroad:client>
        </soap:Header>
        <soap:Body>
          <ext:UpdateDocumentAndCommitIn>
            <ext:workflowId>${workflowId}</ext:workflowId>
            <ext:taskTemplateId>${taskTemplateId}</ext:taskTemplateId>
            <ext:documentDataObject>
              { "result": { "sourceCode": "${sourceCode}", "applicationNumber": "${applicationNumber}", "applicationStatusCode": "${applicationStatusCode}", "changeDate": "${changeDate}", "reason": "${reason}" } }
            </ext:documentDataObject>
          </ext:UpdateDocumentAndCommitIn>
        </soap:Body>
      </soap:Envelope>
    `;

    await ctx.app
      .request()
      .post('/external-services/workflow/soap')
      .set('Content-Type', 'application/xml')
      .send(soapRequest)
      .expect(200)
      .expect((response) => {
        expect(response.text).toMatchInlineSnapshot(`
"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ext="ext">
  <soapenv:Header/>
  <soapenv:Body>
    <ext:UpdateDocumentAndCommitOut>
      <ext:task>
        <id>875ae259-d19e-456a-973e-5137e2244146</id>
        <workflowId>e8c65cba-e899-4da8-966b-a308d0169e30</workflowId>
        <documentId>875ae259-d19e-456a-973e-5137e2244146</documentId>
        <finished>true</finished>
        <finishedAt/>
      </ext:task>
    </ext:UpdateDocumentAndCommitOut>
  </soapenv:Body>
</soapenv:Envelope>"
`);
      });
  });

  it('should be able to update a document via SOAP call (with base64 data object)', async () => {
    const workflowId = WORKFLOW_FIXTURES[2].id;
    const taskTemplateId = 31689003;

    const xRoadInstance = 'SUBSYSTEM';
    const memberClass = 'GOV';
    const memberCode = '000000';
    const subsystemCode = 'SUBSYSTEM';
    const sourceCode = 'null';
    const applicationNumber = 'null';
    const applicationStatusCode = 'null';
    const changeDate = 'null';
    const reason = 'null';

    let payload = `{ "result": { "sourceCode": "${sourceCode}", "applicationNumber": "${applicationNumber}", "applicationStatusCode": "${applicationStatusCode}", "changeDate": "${changeDate}", "reason": "${reason}" } }`;
    payload = Buffer.from(payload).toString('base64');

    const soapRequest = `
      <soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xroad="http://x-road.eu/xsd/xroad.xsd" xmlns:ext="ext">
        <soapenv:Header>
          <xroad:protocolVersion>4.0</xroad:protocolVersion>
          <xroad:id>unique-id</xroad:id>
          <xroad:userId>Basic dGVzdDp0ZXN0IC1uCg==</xroad:userId>
          <xroad:service>
            <xroad:xRoadInstance>${xRoadInstance}</xroad:xRoadInstance>
            <xroad:memberClass>${memberClass}</xroad:memberClass>
            <xroad:memberCode>${memberCode}</xroad:memberCode>
            <xroad:subsystemCode>${subsystemCode}</xroad:subsystemCode>
            <xroad:serviceCode>UpdateDocumentAndCommit</xroad:serviceCode>
          </xroad:service>
          <xroad:client>
            <xroad:xRoadInstance>${xRoadInstance}</xroad:xRoadInstance>
            <xroad:memberClass>${memberClass}</xroad:memberClass>
            <xroad:memberCode>${memberCode}</xroad:memberCode>
            <xroad:subsystemCode>${subsystemCode}</xroad:subsystemCode>
          </xroad:client>
        </soapenv:Header>
        <soapenv:Body>
          <ext:UpdateDocumentAndCommitIn>
            <ext:workflowId>${workflowId}</ext:workflowId>
            <ext:taskTemplateId>${taskTemplateId}</ext:taskTemplateId>
            <ext:documentDataObject>${payload}</ext:documentDataObject>
          </ext:UpdateDocumentAndCommitIn>
        </soapenv:Body>
      </soapenv:Envelope>
    `;
    await ctx.app
      .request()
      .post('/external-services/workflow/soap')
      .set('Content-Type', 'application/xml')
      .send(soapRequest)
      .expect(200)
      .expect((response) => {
        expect(response.text).toMatchInlineSnapshot(`
"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ext="ext">
  <soapenv:Header/>
  <soapenv:Body>
    <ext:UpdateDocumentAndCommitOut>
      <ext:task>
        <id>8644dfbf-c590-4aae-b55e-01f33ae86460</id>
        <workflowId>7512ff43-abe4-4e9c-b814-8319d49dc891</workflowId>
        <documentId>8644dfbf-c590-4aae-b55e-01f33ae86460</documentId>
        <finished>true</finished>
        <finishedAt/>
      </ext:task>
    </ext:UpdateDocumentAndCommitOut>
  </soapenv:Body>
</soapenv:Envelope>"
`);
      });
  });

  describe('GET /external-services/ping-rest', () => {
    it('should be able to ping-rest', async () => {
      await ctx.app
        .request()
        .get('/external-services/ping-rest')
        .expect(200)
        .expect((response) => {
          expect(response.body).toEqual({ data: { message: 'pong', processPid: expect.any(Number) } });
        });
    });
  });

  describe('POST /external-services/ping-soap', () => {
    it('should be able to ping-soap', async () => {
      await ctx.app.request().post('/external-services/ping-soap').expect(200);
    });
  });

  describe('PUT /external_services/workflow/:workflow_id/task_template/:task_template_id', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().put('/external_services/workflow/placeholder/task_template/placeholder').expect(401);
    });
  });

  describe('POST /external_services/workflow', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().post('/external_services/workflow').expect(401);
    });
  });

  describe('POST /external_services/attachments/:id', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().post('/external_services/attachments/placeholder').expect(401);
    });
  });

  describe('POST /external_services/workflow/:workflow_id/task_template/:task_template_id/calc_payment', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().post('/external_services/workflow/placeholder/task_template/placeholder/calc_payment').expect(401);
    });
  });

  describe('POST /external_services/workflow/:workflow_id/task_template/:task_template_id/commit', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().post('/external_services/workflow/placeholder/task_template/placeholder/commit').expect(401);
    });
  });

  describe('GET /external_services/workflow/:workflow_id/task_template/:task_template_id/document', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().get('/external_services/workflow/placeholder/task_template/placeholder/document').expect(401);
    });
  });
});

describe('PersistLink', () => {
  // Mock the log module
  const mockLog = {
    save: jest.fn(),
  };
  // Mock global config
  const mockConfig = {
    persist_link: {
      server: 'https://test-server.com',
      port: 443,
      routes: {
        generateQr: '/custom/qr',
        ping: '/custom/ping',
        pingWithAuth: '/custom/ping_auth',
      },
      token: 'test-token-123',
      urlToDocument: 'https://frontend.com/document',
      urlToCaseAndProceeding: 'https://frontend.com/case',
      serverName: 'test-server',
      getLinkToFilestorageTimeout: 25000,
    },
  };

  let persistLink;
  let axios: any;
  let PersistLink: any;

  // axios is mocked only for the isolated module registry that PersistLink is loaded from, so the shared app keeps real axios.
  beforeAll(() => {
    jest.isolateModules(() => {
      jest.doMock('axios', () => jest.fn());
      axios = require('axios');
      require('../src/lib/context').setAppContext({ log: mockLog as any, config: mockConfig as any });
      PersistLink = require('../src/lib/persist_link').PersistLink;
      jest.dontMock('axios');
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();

    // Reset singleton
    (PersistLink as any).singleton = null;

    persistLink = new PersistLink();
  });

  describe('Constructor and Singleton Pattern', () => {
    it('should create a singleton instance', () => {
      const instance1 = new PersistLink();
      const instance2 = new PersistLink();

      expect(instance1).toBe(instance2);
      expect((PersistLink as any).singleton).toBe(instance1);
    });

    it('should use default config when no config provided', () => {
      (PersistLink as any).singleton = null;

      const instance = new PersistLink({});

      expect(instance.config.server).toBe('https://persist-link-test-court-services.liquio.local');
      expect(instance.config.port).toBe(443);
      expect(instance.config.token).toBe('<removed>');
    });

    it('should merge provided config with defaults', () => {
      (PersistLink as any).singleton = null;

      const customConfig = {
        server: 'https://custom-server.com',
        token: 'custom-token',
        routes: {
          generateQr: '/custom/generate',
        },
      };

      const instance = new PersistLink(customConfig);

      expect(instance.config.server).toBe('https://custom-server.com');
      expect(instance.config.token).toBe('custom-token');
      expect(instance.config.routes.generateQr).toBe('/custom/generate');
      expect(instance.config.routes.ping).toBe('/test/ping'); // Should keep default
    });

    it('should set up URL properties correctly', () => {
      expect(persistLink.generateQr).toBe('https://test-server.com:443/custom/qr');
      expect(persistLink.sendTestPingUrl).toBe('https://test-server.com:443/custom/ping_auth');
      expect(persistLink.getLinkToFilestorageTimeout).toBe(25000);
    });
  });

  describe('getQrAndLinkToDocument', () => {
    const documentId = 'doc-123';
    const mockResponse = {
      status: 200,
      data: {
        data: {
          link: 'https://example.com/link',
          qrCode: '<svg>QR code</svg>',
        },
      },
    };

    it('should successfully get QR and link to document', async () => {
      (axios as any).mockResolvedValue(mockResponse);

      const result = await persistLink.getQrAndLinkToDocument(documentId);

      expect(result).toEqual(mockResponse.data.data);
      expect(axios).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://test-server.com:443/custom/qr',
        headers: {
          'Content-Type': 'application/json',
          token: 'test-token-123',
        },
        data: {
          type: 'simple',
          options: {
            url: `https://frontend.com/document/${documentId}`,
            redirect: true,
          },
          small: true,
        },
        validateStatus: expect.any(Function),
      });

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-document-request-params', expect.any(Object));
      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-document-response', mockResponse.data.data);
    });

    it('should reject on axios error', async () => {
      const error = new Error('Network error');
      (axios as any).mockRejectedValue(error);

      await expect(persistLink.getQrAndLinkToDocument(documentId)).rejects.toThrow('Network error');

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-document-response-error', error);
    });

    it('should reject on non-200 status code', async () => {
      const errorResponse = {
        status: 500,
        statusText: 'Internal Server Error',
        data: null,
      };
      (axios as any).mockResolvedValue(errorResponse);

      await expect(persistLink.getQrAndLinkToDocument(documentId)).rejects.toThrow('HTTP 500: Internal Server Error');
    });
  });

  describe('getQrAndLinkToCase', () => {
    const caseId = 'case-456';
    const mockResponse = {
      status: 200,
      data: {
        data: {
          link: 'https://example.com/case-link',
          qrCode: '<svg>Case QR code</svg>',
        },
      },
    };

    it('should successfully get QR and link to case', async () => {
      (axios as any).mockResolvedValue(mockResponse);

      const result = await persistLink.getQrAndLinkToCase(caseId);

      expect(result).toEqual(mockResponse.data.data);
      expect(axios).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://test-server.com:443/custom/qr',
        headers: {
          'Content-Type': 'application/json',
          token: 'test-token-123',
        },
        data: {
          type: 'simple',
          options: {
            url: `https://frontend.com/case=${caseId}`,
            redirect: true,
          },
          small: true,
        },
        validateStatus: expect.any(Function),
      });

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-case-request-params', expect.any(Object));
      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-case-response', mockResponse.data.data);
    });

    it('should reject on error', async () => {
      const error = new Error('Case error');
      (axios as any).mockRejectedValue(error);

      await expect(persistLink.getQrAndLinkToCase(caseId)).rejects.toThrow('Case error');

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-case-response-error', error);
    });
  });

  describe('getQrAndLinkToProceeding', () => {
    const proceedingId = 'proc-789';
    const caseId = 'case-456';
    const mockResponse = {
      status: 200,
      data: {
        data: {
          link: 'https://example.com/proceeding-link',
          qrCode: '<svg>Proceeding QR code</svg>',
        },
      },
    };

    it('should successfully get QR and link to proceeding', async () => {
      (axios as any).mockResolvedValue(mockResponse);

      const result = await persistLink.getQrAndLinkToProceeding(proceedingId, caseId);

      expect(result).toEqual(mockResponse.data.data);
      expect(axios).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://test-server.com:443/custom/qr',
        headers: {
          'Content-Type': 'application/json',
          token: 'test-token-123',
        },
        data: {
          type: 'simple',
          options: {
            url: `https://frontend.com/case=${caseId}/proceeding=${proceedingId}`,
            redirect: true,
          },
          small: true,
        },
        validateStatus: expect.any(Function),
      });

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-permission-request-params', expect.any(Object));
      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-permission-response', mockResponse.data.data);
    });

    it('should reject on error', async () => {
      const error = new Error('Proceeding error');
      (axios as any).mockRejectedValue(error);

      await expect(persistLink.getQrAndLinkToProceeding(proceedingId, caseId)).rejects.toThrow('Proceeding error');

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-permission-response-error', error);
    });
  });

  describe('Helper Methods', () => {
    const documentId = 'doc-123';
    const caseId = 'case-456';
    const proceedingId = 'proc-789';
    const mockQrAndLink = {
      link: 'https://example.com/link',
      qrCode: '<svg>QR code</svg>',
    };

    beforeEach(() => {
      // Mock the main methods
      persistLink.getQrAndLinkToDocument = jest.fn().mockResolvedValue(mockQrAndLink);
      persistLink.getQrAndLinkToCase = jest.fn().mockResolvedValue(mockQrAndLink);
      persistLink.getQrAndLinkToProceeding = jest.fn().mockResolvedValue(mockQrAndLink);
    });

    describe('getLinkToDocument', () => {
      it('should return only the link from getQrAndLinkToDocument', async () => {
        const result = await persistLink.getLinkToDocument(documentId);

        expect(result).toBe(mockQrAndLink.link);
        expect(persistLink.getQrAndLinkToDocument).toHaveBeenCalledWith(documentId);
      });
    });

    describe('getLinkToCase', () => {
      it('should return only the link from getQrAndLinkToCase', async () => {
        const result = await persistLink.getLinkToCase(caseId);

        expect(result).toBe(mockQrAndLink.link);
        expect(persistLink.getQrAndLinkToCase).toHaveBeenCalledWith(caseId);
      });
    });

    describe('getLinkToProceeding', () => {
      it('should return only the link from getQrAndLinkToProceeding', async () => {
        const result = await persistLink.getLinkToProceeding(proceedingId, caseId);

        expect(result).toBe(mockQrAndLink.link);
        expect(persistLink.getQrAndLinkToProceeding).toHaveBeenCalledWith(proceedingId, caseId);
      });
    });

    describe('getQrLinkToDocument', () => {
      it('should return only the QR code from getQrAndLinkToDocument', async () => {
        const result = await persistLink.getQrLinkToDocument(documentId);

        expect(result).toBe(mockQrAndLink.qrCode);
        expect(persistLink.getQrAndLinkToDocument).toHaveBeenCalledWith(documentId);
      });
    });
  });

  describe('getQrLinkToStaticFileInOpenStack', () => {
    const fileName = 'test-file.pdf';
    const mockResponse = {
      status: 200,
      data: {
        data: {
          qrCode: '<svg>Static file QR code</svg>',
        },
      },
    };

    it('should successfully get QR link to static file in OpenStack', async () => {
      (axios as any).mockResolvedValue(mockResponse);

      const result = await persistLink.getQrLinkToStaticFileInOpenStack(fileName);

      expect(result).toBe(mockResponse.data.data.qrCode);
      expect(axios).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://test-server.com:443/custom/qr',
        headers: {
          'Content-Type': 'application/json',
          token: 'test-token-123',
        },
        data: {
          type: 'openStack',
          options: {
            serverName: 'test-server',
            fileName: fileName,
          },
          small: true,
        },
        validateStatus: expect.any(Function),
      });

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-static-file-request-params', expect.any(Object));
      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-static-file-response', mockResponse.data.data.qrCode);
    });

    it('should reject on error', async () => {
      const error = new Error('OpenStack error');
      (axios as any).mockRejectedValue(error);

      await expect(persistLink.getQrLinkToStaticFileInOpenStack(fileName)).rejects.toThrow('OpenStack error');

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-static-file-response-error', error);
    });
  });

  describe('getLinkToStaticFileInFilestorage', () => {
    const fileId = 'file-123';
    const definedHash = 'hash-456';
    const mockResponse = {
      status: 200,
      data: {
        data: {
          link: 'https://filestorage.com/file/link',
        },
      },
    };

    it('should successfully get link to static file in Filestorage', async () => {
      (axios as any).mockResolvedValue(mockResponse);

      const result = await persistLink.getLinkToStaticFileInFilestorage(fileId, definedHash);

      expect(result).toBe(mockResponse.data.data.link);
      expect(axios).toHaveBeenCalledWith({
        method: 'POST',
        url: 'https://test-server.com:443/custom/qr',
        headers: {
          'Content-Type': 'application/json',
          token: 'test-token-123',
        },
        data: {
          type: 'filestorage',
          options: {
            serverName: 'test-server',
            fileId: fileId,
          },
          definedHash: definedHash,
          small: true,
        },
        timeout: 25000,
        validateStatus: expect.any(Function),
      });

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-static-file-request-params', expect.any(Object));
      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-static-file-response', mockResponse.data.data);
    });

    it('should reject on error and log response data', async () => {
      const error: any = new Error('Filestorage error');
      error.response = { data: { error: 'File not found' } };
      (axios as any).mockRejectedValue(error);

      await expect(persistLink.getLinkToStaticFileInFilestorage(fileId, definedHash)).rejects.toThrow('Filestorage error');

      expect(mockLog.save).toHaveBeenCalledWith('get-persist-link-to-static-file-response-error', {
        error,
        body: { error: 'File not found' },
      });
    });
  });

  describe('sendPingRequest', () => {
    const mockResponseHeaders = {
      version: '1.0.0',
      customer: 'test-customer',
      environment: 'test',
    };
    const mockResponseData = { data: { status: 'ok' } };

    it('should successfully send ping request', async () => {
      (axios as any).mockResolvedValue({
        status: 200,
        headers: mockResponseHeaders,
        data: mockResponseData,
      });

      const result = await persistLink.sendPingRequest();

      expect(result).toEqual({
        version: '1.0.0',
        customer: 'test-customer',
        environment: 'test',
        body: { status: 'ok' },
      });

      expect(axios).toHaveBeenCalledWith({
        method: 'GET',
        url: 'https://test-server.com:443/custom/ping_auth',
        headers: { token: 'test-token-123' },
        validateStatus: expect.any(Function),
      });
    });

    it('should reject on axios error', async () => {
      const error = new Error('Ping error');
      // Mock console.log to avoid output during tests
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      (axios as any).mockRejectedValue(error);

      await expect(persistLink.sendPingRequest()).rejects.toThrow('Ping error');

      expect(consoleSpy).toHaveBeenCalledWith('error', error);
      consoleSpy.mockRestore();
    });

    it('should reject on non-200 status code', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      (axios as any).mockResolvedValue({
        status: 500,
        statusText: 'Internal Server Error',
      });

      await expect(persistLink.sendPingRequest()).rejects.toThrow('HTTP 500: Internal Server Error');

      expect(consoleSpy).toHaveBeenCalledWith('error', expect.any(Error));
      consoleSpy.mockRestore();
    });

    it('should handle empty response body gracefully', async () => {
      (axios as any).mockResolvedValue({
        status: 200,
        headers: mockResponseHeaders,
        data: {},
      });

      const result = await persistLink.sendPingRequest();

      expect(result).toEqual({
        version: '1.0.0',
        customer: 'test-customer',
        environment: 'test',
        body: undefined, // Since result.data is undefined when parsing '{}'
      });
    });
  });

  describe('Configuration Edge Cases', () => {
    it('should handle missing routes in custom config', () => {
      (PersistLink as any).singleton = null;

      const customConfig = {
        server: 'https://custom.com',
        token: 'custom-token',
        // No routes provided
      };

      const instance = new PersistLink(customConfig);

      expect(instance.config.routes.generateQr).toBe('/link?qr=svg'); // Should use default
      expect(instance.generateQr).toBe('https://custom.com:443/link?qr=svg');
    });

    it('should handle partial routes in custom config', () => {
      (PersistLink as any).singleton = null;

      const customConfig = {
        routes: {
          generateQr: '/custom/qr',
          // Other routes not provided
        },
      };

      const instance = new PersistLink(customConfig);

      expect(instance.config.routes.generateQr).toBe('/custom/qr');
      expect(instance.config.routes.ping).toBe('/test/ping'); // Should use default
    });
  });
});
