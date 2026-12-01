import { setAppContext, resetAppContext } from '../lib/context';
import { TaskBusiness } from './task';
import { Exceptions } from '../exceptions';

describe('TaskBusiness.deleteById', () => {
  let models: any;

  beforeEach(() => {
    (TaskBusiness as any).singleton = undefined;
    models = {
      taskTemplate: { findById: jest.fn(), deleteById: jest.fn() },
      documentTemplate: { findById: jest.fn(), deleteById: jest.fn() },
    };
    setAppContext({ models } as any);
  });

  afterEach(() => resetAppContext());

  it('throws NOT_FOUND when the task template does not exist', async () => {
    models.taskTemplate.findById.mockResolvedValue(null);

    await expect(new TaskBusiness().deleteById(1)).rejects.toBeInstanceOf(Exceptions.NOT_FOUND);
    expect(models.taskTemplate.deleteById).not.toHaveBeenCalled();
  });

  it('deletes task and document templates', async () => {
    models.taskTemplate.findById.mockResolvedValue({ id: 1, documentTemplateId: 2 });
    models.documentTemplate.findById.mockResolvedValue({ id: 2 });

    await new TaskBusiness().deleteById(1);

    expect(models.taskTemplate.deleteById).toHaveBeenCalledWith(1);
    expect(models.documentTemplate.deleteById).toHaveBeenCalledWith(2);
  });
});
