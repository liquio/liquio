import { InternalServerErrorException } from '@nestjs/common';
import { verifySolution } from 'altcha-lib/v1';

import { CaptchaService } from './captcha.service';

const makeService = (cfg: Record<string, unknown> | undefined) =>
  new CaptchaService({ get: jest.fn((key: string) => (key === 'captcha' ? cfg : null)) } as never);

const baseCfg = { isEnabled: true, isEnabledFor: ['svc.method', 'wild.*'], hmacKey: 'test-hmac-key' };

describe('CaptchaService', () => {
  describe('getCaptcha (altcha-lib createChallenge)', () => {
    it('returns null when captcha is disabled', async () => {
      expect(await makeService({ ...baseCfg, isEnabled: false }).getCaptcha('svc', 'method')).toBeNull();
    });

    it('returns null for a service/method that is not enabled', async () => {
      expect(await makeService(baseCfg).getCaptcha('other', 'method')).toBeNull();
    });

    it('returns a challenge with the expected shape', async () => {
      const challenge = await makeService(baseCfg).getCaptcha('svc', 'method');

      expect(challenge).toEqual({
        algorithm: 'SHA-256',
        challenge: expect.stringMatching(/^[0-9a-f]{64}$/),
        salt: expect.any(String),
        signature: expect.stringMatching(/^[0-9a-f]{64}$/),
        maxnumber: 1000000,
      });
    });

    it('supports wildcard method', async () => {
      expect(await makeService(baseCfg).getCaptcha('wild', 'anything')).not.toBeNull();
    });

    it('produces a challenge whose signature is verifiable with the configured hmac key', async () => {
      const service = makeService(baseCfg);
      const challenge = await service.getCaptcha('svc', 'method');
      const [hmacKey] = service.getHmacKeys();

      // Solve by brute force with a deliberately small number found via the known hash
      const { createHash } = await import('crypto');
      let number = -1;
      for (let i = 0; i <= challenge!.maxnumber!; i++) {
        if (
          createHash('sha256')
            .update(challenge!.salt + i)
            .digest('hex') === challenge!.challenge
        ) {
          number = i;
          break;
        }
      }
      expect(number).toBeGreaterThanOrEqual(0);

      const payload = Buffer.from(
        JSON.stringify({
          algorithm: challenge!.algorithm,
          challenge: challenge!.challenge,
          number,
          salt: challenge!.salt,
          signature: challenge!.signature,
        }),
      ).toString('base64');

      expect(await verifySolution(payload, hmacKey)).toBe(true);
      expect(await verifySolution(payload, 'wrong-key')).toBe(false);
      expect(await verifySolution(payload, hmacKey, true)).toBe(true);
    }, 60000);

    it('rejects a solution with a wrong number', async () => {
      const service = makeService(baseCfg);
      const challenge = await service.getCaptcha('svc', 'method');
      const [hmacKey] = service.getHmacKeys();
      const payload = Buffer.from(JSON.stringify({ ...challenge, number: -5 })).toString('base64');

      expect(await verifySolution(payload, hmacKey)).toBe(false);
    });
  });

  describe('getHmacKeys', () => {
    it('throws when hmac key is not configured', () => {
      expect(() => makeService({ ...baseCfg, hmacKey: undefined }).getHmacKeys()).toThrow(InternalServerErrorException);
    });

    it('returns 5 hex sha256 keys', () => {
      const keys = makeService(baseCfg).getHmacKeys();
      expect(keys).toHaveLength(5);
      keys.forEach((k) => expect(k).toMatch(/^[0-9a-f]{64}$/));
    });
  });
});
