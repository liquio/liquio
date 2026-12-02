// Import.
import { TestApp } from './test_app';

describe('Monitoring (removed system endpoint)', () => {
  const ctx = TestApp.use();

  it('should not expose /monitoring/system', async () => {
    await ctx.setup();

    const response = await ctx.app.request().get('/monitoring/system').expect(404);

    expect(response.body).not.toHaveProperty('data.hostname');
    expect(JSON.stringify(response.body)).not.toMatch(/hostname|cpus|osType/);
  });
});
