import generatePassword from 'password-generator';

import { getConfig } from 'core/helpers/configLoader';
import { createPkcePair, storePkceVerifier, clearPkceVerifier } from 'core/helpers/pkce';
import storage from 'helpers/storage';

let pending: Promise<void> | null = null;

const redirect = async (): Promise<void> => {
  const config = getConfig();
  const { pathname, search } = window.location;

  let signature = storage.getItem('cabState');

  if (pathname !== '/') {
    storage.setItem('backUrl', pathname + (search || ''));
  }

  if (!signature) {
    const signa = generatePassword(20, false);
    storage.setItem('cabState', signa);
    signature = storage.getItem('cabState');
  }

  const pair = await createPkcePair();
  const pkce =
    pair && storePkceVerifier(pair.codeVerifier)
      ? `&code_challenge=${pair.codeChallenge}&code_challenge_method=S256`
      : '';
  if (!pair) {
    clearPkceVerifier();
  }

  if (config?.idAuthLink && config?.clientId) {
    (window as unknown as { location: string }).location =
      config.idAuthLink +
      `?redirect_uri=${window?.location?.origin}/&client_id=${config?.clientId}&state=${signature}` +
      pkce;
    return;
  }

  (window as unknown as { location: string }).location =
    (config.authLink || '/redirect/auth') + `?state=${signature}` + pkce;
};

export async function startLogin(): Promise<void> {
  if (!pending) {
    pending = redirect();
  }
  return pending;
}

export default () => {
  void startLogin();
  return null;
};
