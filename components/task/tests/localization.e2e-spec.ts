import { TestApp } from './test-app';
import { expectAuthRequired } from './helpers/auth_guard';

const ctx = TestApp.use({ fixtures: false });

describe('LocalizationLanguage Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee0904c';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /localization-languages', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/localization-languages');
    });

    it('returns a list of localization languages for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/localization-languages')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(Array.isArray(response.body)).toBe(true);
        });
    });
  });
});

describe('LocalizationText Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee0904d';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /localization-texts', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/localization-texts');
    });

    it('returns a list of localization texts for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/localization-texts')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(Array.isArray(response.body)).toBe(true);
        });
    });
  });
});
