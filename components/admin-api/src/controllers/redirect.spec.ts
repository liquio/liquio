import { RedirectController } from './redirect';
import { resetAppContext, setAppContext } from '../lib/context';

describe('RedirectController', () => {
  const authRedirectUrl = 'http://admin.local/auth';
  const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  let controller: RedirectController;
  let redirect: jest.SpyInstance;

  beforeEach(() => {
    (RedirectController as any).singleton = undefined;
    const config = { auth: { authRedirectUrl, front: 'http://id.local', frontPort: 80, clientId: 'liquio-portal' } };
    setAppContext({ config } as any);
    controller = new RedirectController(config);
    redirect = jest.spyOn(controller, 'redirect').mockImplementation(() => undefined as any);
  });

  afterEach(() => resetAppContext());

  describe('auth', () => {
    it('builds the authorise url without PKCE params', async () => {
      await controller.auth({ query: { state: 'abc' } }, {});

      expect(redirect).toHaveBeenCalledWith(
        {},
        `http://id.local:80/authorise?redirect_uri=${encodeURIComponent(authRedirectUrl)}&client_id=liquio-portal&state=abc`,
      );
    });

    it('passes code_challenge and code_challenge_method', async () => {
      await controller.auth({ query: { state: 'abc', code_challenge: challenge, code_challenge_method: 'S256' } }, {});

      const params = new URL(redirect.mock.calls[0][1]).searchParams;
      expect(params.get('code_challenge')).toBe(challenge);
      expect(params.get('code_challenge_method')).toBe('S256');
    });

    it('drops array values', async () => {
      await controller.auth({ query: { code_challenge: [challenge, 'x'], code_challenge_method: ['S256'] } }, {});

      const params = new URL(redirect.mock.calls[0][1]).searchParams;
      expect(params.has('code_challenge')).toBe(false);
      expect(params.has('code_challenge_method')).toBe(false);
    });
  });
});
