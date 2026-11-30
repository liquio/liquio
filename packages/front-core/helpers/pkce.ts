export const PKCE_VERIFIER_KEY = 'pkceCodeVerifier';

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 32 random bytes → 43-char verifier; challenge = BASE64URL(SHA-256(ASCII(verifier))). Null without WebCrypto. */
export async function createPkcePair(): Promise<PkcePair | null> {
  const webCrypto = globalThis.crypto;
  if (!webCrypto?.subtle?.digest || !webCrypto?.getRandomValues) {
    console.warn('PKCE unavailable: WebCrypto requires a secure context');
    return null;
  }

  const random = webCrypto.getRandomValues(new Uint8Array(32));
  const codeVerifier = base64UrlEncode(random);
  const digest = await webCrypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  return { codeVerifier, codeChallenge: base64UrlEncode(new Uint8Array(digest)) };
}

/** Stores the verifier in sessionStorage; returns false when sessionStorage is unavailable. */
export function storePkceVerifier(codeVerifier: string): boolean {
  try {
    window.sessionStorage.setItem(PKCE_VERIFIER_KEY, codeVerifier);
    return true;
  } catch {
    return false;
  }
}

/** Reads and removes the stored verifier (one-time use). */
export function takePkceVerifier(): string | null {
  try {
    const value = window.sessionStorage.getItem(PKCE_VERIFIER_KEY);
    window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    return value || null;
  } catch {
    return null;
  }
}

export function clearPkceVerifier(): void {
  try {
    window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  } catch {
    // sessionStorage unavailable
  }
}
