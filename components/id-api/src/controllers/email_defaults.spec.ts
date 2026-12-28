import { matchedData } from 'express-validator';

import { Models } from '../models';
import { Services } from '../services';
import { SignUpController } from './sign_up.controller';
import { UserController } from './user.controller';

jest.mock('express-validator', () => ({ ...jest.requireActual('express-validator'), matchedData: jest.fn() }));
jest.mock('../middleware/authenticate', () => ({ AuthMiddleware: { get: jest.fn().mockReturnValue({}) } }));
jest.mock('../middleware/session', () => ({ saveSession: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../models', () => ({ Models: { model: jest.fn() } }));
jest.mock('../services', () => ({ Services: { service: jest.fn() } }));
jest.mock('@liquio/back-core', () => {
  const instance = { save: jest.fn() };
  return { Log: { getInstance: () => instance }, getTraceId: jest.fn(), appendTraceMeta: jest.fn() };
});

describe('account email texts', () => {
  const EMAIL = 'a@b.com';
  const RESET_URL = 'https://app.example/reset';
  const RESET_LINK = `${RESET_URL}?token=tok&email=a%40b.com`;
  const router = { get: jest.fn(), post: jest.fn() } as any;
  const req = { ip: '9.9.9.9', session: {}, body: {} } as any;

  const configured = {
    confirmCodeEmailHeader: 'Реєстрація',
    confirmCodeEmailChangeHeader: 'Зміна пошти',
    accountExistsEmailHeader: 'Запис існує',
    accountExistsEmailText: 'Увійдіть.',
    resetPasswordSubject: 'Скидання',
    resetPasswordBody: 'Посилання: {{link}}',
  };

  let auth: any;
  let notify: any;
  let res: any;

  beforeEach(() => {
    jest.clearAllMocks();
    auth = {
      consumeSendQuota: jest.fn().mockResolvedValue(true),
      getUser: jest.fn().mockResolvedValue(null),
      removeConfirmCode: jest.fn(),
      saveConfirmCodeAsync: jest.fn(),
      generatePinCode: jest.fn().mockReturnValue('123456'),
      updateLocalPassword: jest.fn().mockResolvedValue(true),
    };
    notify = { sendMail: jest.fn() };
    const passwordManager = { generateSecureToken: () => 'tok', hashToken: () => 'hash' };
    (Services.service as jest.Mock).mockImplementation((name: string) =>
      name === 'auth' ? auth : name === 'passwordManager' ? passwordManager : notify,
    );
    const models: Record<string, any> = {
      user: { findOne: jest.fn().mockResolvedValue({ dataValues: { userId: 'u1', email: EMAIL } }) },
      userServices: {
        findOne: jest.fn().mockResolvedValue({ dataValues: { id: 1, userId: 'u1', data: {} } }),
        update: jest.fn(),
      },
      userAdminAction: { create: jest.fn() },
    };
    (Models.model as jest.Mock).mockImplementation((name: string) => models[name]);
    res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
  });

  const controllers = (texts: Partial<typeof configured>) => {
    const { resetPasswordSubject, resetPasswordBody, ...root } = texts;
    const local = { isEnabled: true, isForgotPasswordEnabled: true, resetPasswordUrl: RESET_URL, resetPasswordSubject, resetPasswordBody };
    const config = { ...root, passwordManager: { allowAdminSet: false }, auth_providers: { local } };
    return { signUp: new SignUpController(router, { config } as any), user: new UserController(router, { config } as any) };
  };

  const send = {
    confirmation: async (texts: Partial<typeof configured>) => {
      (matchedData as jest.Mock).mockReturnValue({ email: EMAIL });
      await controllers(texts).signUp.sendEmailConfirm(req, res);
    },
    accountExists: async (texts: Partial<typeof configured>) => {
      (matchedData as jest.Mock).mockReturnValue({ email: EMAIL });
      auth.getUser.mockResolvedValue({ userId: 'u1', status: 'active' });
      await controllers(texts).signUp.sendEmailConfirm(req, res);
    },
    emailChange: async (texts: Partial<typeof configured>) => {
      (matchedData as jest.Mock).mockReturnValue({ email: EMAIL });
      await controllers(texts).user.sendToNewEmailCode(req, res);
    },
    adminReset: async (texts: Partial<typeof configured>) => {
      await controllers(texts).user.setPassword({ body: { userId: 'u1' } } as any, res);
    },
    forgotPassword: async (texts: Partial<typeof configured>) => {
      await controllers(texts).user.forgotPassword({ ...req, body: { email: EMAIL } }, res);
    },
  };

  const resetDefault = [`Follow the link to reset your password: ${RESET_LINK}`, 'Password reset request'];

  it.each([
    ['confirmation', ['123456', 'Registration Confirmation']],
    [
      'accountExists',
      ['An account already exists for this email address. Log in, or reset your password if you have forgotten it.', 'Account already exists'],
    ],
    ['emailChange', ['123456', 'Email Confirmation']],
    ['adminReset', resetDefault],
    ['forgotPassword', resetDefault],
  ] as const)('sends the English %s email when no texts are configured', async (kind, [text, subject]) => {
    await send[kind]({});

    expect(notify.sendMail).toHaveBeenCalledTimes(1);
    expect(notify.sendMail).toHaveBeenCalledWith(EMAIL, text, subject);
  });

  it.each([
    ['confirmation', ['123456', configured.confirmCodeEmailHeader]],
    ['accountExists', [configured.accountExistsEmailText, configured.accountExistsEmailHeader]],
    ['emailChange', ['123456', configured.confirmCodeEmailChangeHeader]],
    ['adminReset', [`Посилання: ${RESET_LINK}`, configured.resetPasswordSubject]],
    ['forgotPassword', [`Посилання: ${RESET_LINK}`, configured.resetPasswordSubject]],
  ] as const)('sends the configured %s email', async (kind, [text, subject]) => {
    await send[kind](configured);

    expect(notify.sendMail).toHaveBeenCalledWith(EMAIL, text, subject);
  });

  it('gives the same public answer for a registered and an unknown address', async () => {
    await send.confirmation({});
    await send.accountExists({});

    expect(res.status).not.toHaveBeenCalled();
    expect(res.send.mock.calls).toEqual([['null'], ['null']]);
  });
});
