import { advanceIdSequence } from './sequence';

describe('advanceIdSequence', () => {
  it('runs one query with the table name and passes the transaction through', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const transaction: any = { id: 'trx' };

    await advanceIdSequence({ query } as any, 'number_templates', transaction);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('public.number_templates');
    expect(query.mock.calls[0][1]).toEqual({ transaction });
  });

  it('throws on an invalid table name without querying', async () => {
    const query = jest.fn();

    await expect(advanceIdSequence({ query } as any, 'x; drop')).rejects.toThrow('Invalid table name');
    expect(query).not.toHaveBeenCalled();
  });
});
