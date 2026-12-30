import { getConfig } from '../../src/lib/context';

// Adds scoping rules that let a made-up Basic user call the given routes (`METHOD /path`) in the tests of the enclosing block.
export const allowBasicUser = (user: string, routes: string[]) => {
  const rules = routes.map((key) => {
    const [method, route] = key.split(' ');
    return { route, method, basicAuthUsers: [user] };
  });

  beforeAll(() => {
    const basicAuth = getConfig().basic_auth;
    basicAuth.protectedRoutes = [...basicAuth.protectedRoutes, ...rules];
  });

  afterAll(() => {
    const basicAuth = getConfig().basic_auth;
    basicAuth.protectedRoutes = basicAuth.protectedRoutes.filter((rule) => !rules.includes(rule));
  });
};
