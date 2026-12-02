import { TestApp } from './test-app';

describe('EventBusiness', () => {
  const ctx = TestApp.use();

  it('should fail to process event with empty inputs', async () => {
    expect(await ctx.app.eventBusiness.createFromMessage()).toBe(true);

    expect(ctx.app.log.logs.find((log) => log.type === 'event-handling-by-message-from-queue-error')).toBeDefined();
    expect(ctx.app.log.logs.find((log) => log.type === 'unknown-error')).toBeDefined();

    ctx.app.log.clear();

    expect(await ctx.app.eventBusiness.createFromMessage({}));

    expect(ctx.app.log.logs.find((log) => log.type === 'event-handling-by-message-from-queue-error')).toBeDefined();
    expect(ctx.app.log.logs.find((log) => log.type === 'unknown-error')).toBeDefined();
  });
});
