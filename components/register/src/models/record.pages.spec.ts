import RecordModel from './record';

const FILTER = { registerId: 1, keyId: 2 };

const row = (number: number) => ({
  id: `id-${number}`,
  key_id: FILTER.keyId,
  data: { number },
  getDataValue: () => `2025-01-01 00:00:00.00000${number % 10}+00`,
});

/** A model over `total` rows that answers a query with the rows following the queried position. */
const setup = (total: number) => {
  const rows = Array.from({ length: total }, (_, index) => row(index));
  const findAll = jest.fn(async ({ replacements, limit }: { replacements?: { id: string }; limit: number }) => {
    const start = replacements ? rows.findIndex(({ id }) => id === replacements.id) + 1 : 0;
    return rows.slice(start, start + limit);
  });
  const model: RecordModel = Object.create(RecordModel.prototype);
  Object.assign(model, { model: { findAll } });
  return { model, findAll };
};

const collect = async (model: RecordModel, pageSize: number) => {
  const pages: string[][] = [];
  for await (const page of model.iteratePages(FILTER, pageSize)) pages.push(page.map(({ id }) => id));
  return pages;
};

describe('RecordModel.iteratePages', () => {
  it.each([
    [0, []],
    [2, [2]],
    [3, [3]],
    [4, [3, 1]],
  ])('yields each of %i records once, in pages of 3 without an empty one', async (total, sizes) => {
    const pages = await collect(setup(total).model, 3);

    expect(pages.map((page) => page.length)).toEqual(sizes);
    expect(pages.flat()).toEqual(Array.from({ length: total }, (_, index) => `id-${index}`));
  });

  it('continues from the creation time text and ID of the last record read', async () => {
    const { model, findAll } = setup(4);
    await collect(model, 3);

    expect(findAll.mock.calls.map(([query]) => query.replacements)).toEqual([undefined, { createdAt: '2025-01-01 00:00:00.000002+00', id: 'id-2' }]);
  });

  it('reads only the pages that the consumer asks for', async () => {
    const { model, findAll } = setup(10);
    for await (const page of model.iteratePages(FILTER, 3)) {
      expect(page).toHaveLength(3);
      break;
    }

    expect(findAll).toHaveBeenCalledTimes(1);
  });

  it('yields the first page, then throws the error of the second read', async () => {
    const { model, findAll } = setup(4);
    const error = new Error('db is down');
    findAll.mockResolvedValueOnce([row(0), row(1), row(2)]).mockRejectedValueOnce(error);
    const pages = model.iteratePages(FILTER, 3);

    await expect(pages.next()).resolves.toMatchObject({ value: [{ id: 'id-0' }, { id: 'id-1' }, { id: 'id-2' }] });
    await expect(pages.next()).rejects.toBe(error);
  });
});
