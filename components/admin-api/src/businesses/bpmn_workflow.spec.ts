import { resetAppContext, setAppContext } from '../lib/context';
import { BpmnWorkflowBusiness } from './bpmn_workflow';

jest.mock('@liquio/back-core', () => ({ ...jest.requireActual('@liquio/back-core'), getRegisterApiClient: jest.fn() }));

describe('BpmnWorkflowBusiness.copy', () => {
  let create: jest.Mock;

  const copy = async (template: { name?: string; description?: string }) => {
    const record = {
      workflowTemplate: { id: 5, xmlBpmnSchema: '<bpmn/>', data: {}, ...template },
      taskTemplates: [],
      documentTemplates: [],
      gatewayTemplates: [],
      eventTemplates: [],
      diffs: [],
    };
    setAppContext({
      redis: { get: jest.fn().mockResolvedValue(JSON.stringify(record)), delete: jest.fn() },
      models: {
        workflowTemplate: { getLatest: jest.fn().mockResolvedValue({ id: 7 }), create },
        workflowHistory: { create: jest.fn() },
      },
      db: { transaction: jest.fn().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }) },
      log: { save: jest.fn() },
    });

    await new BpmnWorkflowBusiness({}).copy(5, 'request', [], { userId: 'user' });
    return create.mock.calls[0][0];
  };

  beforeEach(() => {
    create = jest.fn();
  });

  afterEach(() => resetAppContext());

  it('prefixes the name and description in Latin letters', async () => {
    const copied = await copy({ name: 'Leave request', description: 'Annual leave' });

    expect(copied.name).toBe('Copy - Leave request');
    expect(copied.description).toBe('Copy - Annual leave');
  });

  it('leaves a missing description empty', async () => {
    const copied = await copy({ name: 'Leave request' });

    expect(copied.description).toBeUndefined();
  });

  it('leaves an empty name and description empty', async () => {
    const copied = await copy({ name: '', description: '' });

    expect(copied.name).toBe('');
    expect(copied.description).toBe('');
  });
});
