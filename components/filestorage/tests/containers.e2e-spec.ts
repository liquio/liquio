import { TestApp, TEST_AUTH_HEADER } from './test-app';

const AUTH_HEADER = TEST_AUTH_HEADER;

describe('Containers Controller', () => {
  const ctx = TestApp.use();

  describe('GET /containers', () => {
    it('should require auth', async () => {
      await ctx.app.request().get('/containers').expect(401);
    });

    it('should return the seeded default container', async () => {
      const response = await ctx.app.request().get('/containers').set('Authorization', AUTH_HEADER).expect(200);

      expect(response.body.data.some((container) => container.id === 1 && container.name === 'default')).toBe(true);
    });
  });

  describe('POST /containers', () => {
    it('should create a container', async () => {
      const response = await ctx.app
        .request()
        .post('/containers')
        .set('Authorization', AUTH_HEADER)
        .send({ name: 'test-container', description: 'A test container', meta: { foo: 'bar' } })
        .expect(200);

      expect(response.body.data).toMatchObject({ name: 'test-container', description: 'A test container' });
      expect(response.body.data.id).toBeDefined();
    });
  });

  describe('GET /containers/:id', () => {
    it('should return 404 for an unknown id', async () => {
      await ctx.app.request().get('/containers/999999').set('Authorization', AUTH_HEADER).expect(404);
    });

    it('should find a container by id', async () => {
      const {
        body: {
          data: { id },
        },
      } = await ctx.app.request().post('/containers').set('Authorization', AUTH_HEADER).send({ name: 'find-me' }).expect(200);

      const response = await ctx.app.request().get(`/containers/${id}`).set('Authorization', AUTH_HEADER).expect(200);

      expect(response.body.data).toMatchObject({ id, name: 'find-me' });
    });
  });

  describe('PUT /containers/:id', () => {
    it('should update a container', async () => {
      const {
        body: {
          data: { id },
        },
      } = await ctx.app.request().post('/containers').set('Authorization', AUTH_HEADER).send({ name: 'before-update' }).expect(200);

      const response = await ctx.app.request().put(`/containers/${id}`).set('Authorization', AUTH_HEADER).send({ name: 'after-update' }).expect(200);

      expect(response.body.data).toMatchObject({ id, name: 'after-update' });
    });
  });

  describe('DELETE /containers/:id', () => {
    it('should delete a container', async () => {
      const {
        body: {
          data: { id },
        },
      } = await ctx.app.request().post('/containers').set('Authorization', AUTH_HEADER).send({ name: 'to-delete' }).expect(200);

      await ctx.app.request().delete(`/containers/${id}`).set('Authorization', AUTH_HEADER).expect(200);
      await ctx.app.request().get(`/containers/${id}`).set('Authorization', AUTH_HEADER).expect(404);
    });
  });
});
