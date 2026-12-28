const mockNotify = { sendSms: jest.fn() };

jest.mock('./base_service', () => ({
  BaseService: class MockBaseService {
    config: any;
    log = { save: jest.fn() };
    constructor(config: any) {
      this.config = config;
    }
    service() {
      return mockNotify;
    }
  },
}));
jest.mock('../lib/oauth_model', () => ({ OAuthModel: class MockOAuthModel {} }));
jest.mock('../middleware/session', () => ({ saveSession: jest.fn() }));
jest.mock('../models', () => ({ Models: { model: jest.fn() } }));

import { AuthService } from './auth.service';

describe('AuthService.sendPhoneConfirmCode SMS text', () => {
  const PHONE = '+380501234567';

  const send = async (config: Record<string, any>) => {
    const auth = new AuthService(config as any, {} as any, {} as any);
    jest.spyOn(auth, 'generatePinCode').mockReturnValue('123456');
    jest.spyOn(auth, 'removePreviousConfirmCodes').mockResolvedValue(undefined as any);
    jest.spyOn(auth, 'saveConfirmCodeAsync').mockResolvedValue(undefined as any);
    await auth.sendPhoneConfirmCode(PHONE);
  };

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['is not set', undefined, 'Code: 123456'],
    ['is set', 'Код: {{code}}', 'Код: 123456'],
    ['repeats the placeholder', '{{code}} is your code #{{code}}', '123456 is your code #123456'],
  ])('when confirmCodeSmsTemplate %s', async (_case, confirmCodeSmsTemplate, text) => {
    await send({ confirmCodeSmsTemplate });

    expect(mockNotify.sendSms).toHaveBeenCalledWith(PHONE, text);
  });
});
