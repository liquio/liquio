import bcrypt from 'bcrypt';
import { body, matchedData, query } from 'express-validator';
import jwt from 'jsonwebtoken';
import Sequelize, { Op, WhereAttributeHash, WhereOptions } from 'sequelize';

import { profileCookieOptions } from '../lib/cookie_options';
import { calculateUserCode } from '../lib/calculate_user_code';
import { avatarByGender, delay, generateRandomBase36, validateEmail } from '../lib/helpers';
import { HttpError, isPublicError, publicError } from '../lib/http_error';
import { legacyConfirmationQueryGuard } from '../lib/legacy_get_confirmation';
import { prepareLoginHistoryData } from '../lib/login_history_extractor';
import { buildNamedClientAuthor, changedPrivilegedFields, checkNamedClientUpdate } from '../lib/privileged_user_update';
import { publicServices } from '../lib/public_services';
import { resolveSafeRedirect } from '../lib/safe_redirect';
import { clampLimit, getUsersReadPolicy, hasFullRead, minimiseUser, toNonNegativeInt } from '../lib/user_read_policy';
import { saveSession } from '../middleware/session';
import { UserAttributes } from '../models';
import { getTaskTokenCacheKey } from '../services/auth.service';
import { ProfileScopeError } from '../services/user.service';
import { Express, NextFunction, Request, Response, Router } from '../types';
import { BaseController } from './base_controller';

const DEFAULT_RESET_PASSWORD_SUBJECT = 'Password reset request';
const DEFAULT_RESET_PASSWORD_BODY = 'Follow the link to reset your password: {{link}}';

const DEFAULT_LIMIT = 10;
const PREPARE_USER_PROVIDER = 'eds';
const HASHING_SALT_ROUNDS = 10;
const DEFAULT_JWT_EXPIRATION_TIME = 60;

export class UserController extends BaseController {
  constructor(router: Router, app: Express) {
    super(router, app, 'user');
  }

  protected registerRoutes() {
    // Public methods
    this.router.get(
      '/subscribe',
      [query('email').optional().isString(), query('phone').optional().isString(), this.handleValidation.bind(this)],
      this.promoSubscribe.bind(this),
    );
    // Confirmation codes and recipients must not travel in URLs (logs, history, Referer): POST with a body is the supported form (SE-3930 IF-05).
    // The GET variants stay for one release behind `legacyGetConfirmation` (default true) and log a deprecation without the query.
    const legacyGet = legacyConfirmationQueryGuard(this.log, this.config);
    this.router.get(
      '/user/info/email/send',
      legacyGet,
      [query('email').isString(), this.handleValidation.bind(this)],
      this.sendToNewEmailCode.bind(this),
    );
    this.router.post('/user/info/email/send', [body('email').isString(), this.handleValidation.bind(this)], this.sendToNewEmailCode.bind(this));
    // User methods
    this.router.get(
      '/logoff/:service',
      [query('forward').default('/').isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.logOff.bind(this),
    );
    this.router.get('/user/info/setValidPhone', this.auth.authorise(), this.setValidPhone.bind(this));
    this.router.post('/user/info/phone/send', this.auth.authorise(), this.sendPhoneConfirmation.bind(this));
    this.router.post('/user/info/phone/confirm', this.auth.authorise(), this.confirmPhone.bind(this));
    this.router.get(
      '/removeConfirmCode',
      legacyGet,
      [query('code').exists().isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.clearConfCode.bind(this),
    );
    this.router.post(
      '/removeConfirmCode',
      [body('code').exists().isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.clearConfCode.bind(this),
    );
    this.router.get(
      '/user/info/email/set',
      legacyGet,
      [
        query('email').exists().isString(),
        query('code_email').exists().isString(),
        query('code_phone').optional().isString(),
        this.handleValidation.bind(this),
      ],
      this.auth.authorise(),
      this.setToNewEmail.bind(this),
    );
    this.router.post(
      '/user/info/email/set',
      [
        body('email').exists().isString(),
        body('code_email').exists().isString(),
        body('code_phone').optional().isString(),
        this.handleValidation.bind(this),
      ],
      this.auth.authorise(),
      this.setToNewEmail.bind(this),
    );
    this.router.get(
      '/user/info/email/check_email_confirmation_code',
      legacyGet,
      [query('email').exists().isString(), query('code_email').exists().isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.checkEmailConfirmationCode.bind(this),
    );
    this.router.post(
      '/user/info/email/check_email_confirmation_code',
      [body('email').exists().isString(), body('code_email').exists().isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.checkEmailConfirmationCode.bind(this),
    );
    this.router.get('/user/info', this.auth.authorise(), this.getUserInfo.bind(this));
    this.router.post('/user/info', this.auth.authorise(), this.updateUserInfo.bind(this));
    this.router.post('/user/two_factor_auth', this.auth.authorise(), this.setTwoFactorAuth.bind(this));
    this.router.get('/user/jwt', this.auth.authorise(), this.getUserJwt.bind(this));
    this.router.get(
      '/user/info/phone/check_phone_confirmation_code',
      legacyGet,
      [query('phone').exists().isString(), query('code_phone').exists().isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.checkPhoneConfirmationCode.bind(this),
    );
    this.router.post(
      '/user/info/phone/check_phone_confirmation_code',
      [body('phone').exists().isString(), body('code_phone').exists().isString(), this.handleValidation.bind(this)],
      this.auth.authorise(),
      this.checkPhoneConfirmationCode.bind(this),
    );
    this.router.post('/user/logout_other_sessions', this.auth.authorise(), this.logoutOtherSessions.bind(this));

    // Admin methods
    this.router.get(
      '/user/info/email/check',
      [query('email').isString(), this.handleValidation.bind(this)],
      this.auth.basic('user:read'),
      this.checkEmail.bind(this),
    );
    this.router.get(
      '/user',
      [
        query('offset').optional().isInt({ min: 0 }).toInt(),
        query('limit').optional().isInt({ min: 0 }).toInt(),
        query('id').optional().isString(),
        query('email').optional().isString(),
        query('emailPrefix').optional().isString(),
        query('phone').optional().isString(),
        query('ipn').optional().isString(),
        query('role').optional().isString(),
        query('search').optional().isString(),
        this.handleValidation.bind(this),
      ],
      this.auth.basic('user:read'),
      this.getUsers.bind(this),
    );
    this.router.post('/user/create_local', this.auth.basic('user:write'), this.createUserLocal.bind(this));
    this.router.get('/user/:id', this.auth.basic('user:read'), this.findUserById.bind(this));
    this.router.delete('/user/:id', this.auth.basic('user:admin'), this.deleteUser.bind(this));
    this.router.post('/user/:id/logout', this.auth.basic('user:write'), this.logoutByUserId.bind(this));
    this.router.get('/user/info/phone', this.auth.basic('user:read'), this.getUserInfoByPhone.bind(this));
    this.router.post('/user/info/id', this.auth.basic('user:read'), this.getUsersInfoById.bind(this));
    this.router.post('/user/info/ipn', this.auth.basic('user:read'), this.getUsersInfoByIpn.bind(this));
    this.router.post('/user/info/edrpou', this.auth.basic('user:read'), this.getUsersInfoByEdrpou.bind(this));
    this.router.post('/user/info/search', this.auth.basic('user:read'), this.searchUsers.bind(this));
    this.router.delete('/user', this.auth.basic('user:admin'), this.deleteUser.bind(this));
    this.router.put('/user/info/onboarding', this.auth.basic('user:write'), this.updateUserOnboarding.bind(this));
    this.router.put('/user/info/:id', this.auth.basic('user:write'), this.updateUserInfoById.bind(this));
    this.router.post('/user/prepare', this.auth.basic('user:write'), this.prepareUser.bind(this));

    // Password management methods
    this.router.post('/user/password/set', this.auth.basic('password:set'), this.setPassword.bind(this));
    this.router.post('/user/password/forgot', this.checkForgotPasswordConfig.bind(this), this.forgotPassword.bind(this));
    this.router.post('/user/password/reset', this.checkForgotPasswordConfig.bind(this), this.passwordReset.bind(this));
  }

  /**
   * Logout other sessions.
   */
  async logoutOtherSessions(req: Request, res: Response): Promise<void> {
    // Define params.
    const userId = req.user && (req.user as any).id;
    const accessToken = req.body.access_token;
    const refreshToken = req.body.refresh_token;
    const destroyAccessTokenWhereQuery = {
      userId,
      accessToken: { [Op.ne]: accessToken },
    };
    const destroyRefreshTokenWhereQuery = {
      userId,
      refreshToken: { [Op.ne]: refreshToken },
    };

    const loginHistoryData = prepareLoginHistoryData(req, {
      actionType: 'logout',
    });
    this.log.save(
      'logout-other-sessions-request',
      {
        userId,
        accessToken,
        refreshToken,
        destroyAccessTokenWhereQuery,
        destroyRefreshTokenWhereQuery,
      },
      'info',
    );

    // Destroy other access tokens.
    if (accessToken) {
      await this.model('accessToken').destroy({
        where: destroyAccessTokenWhereQuery,
      });
    }

    // Destroy other refresh tokens.
    if (refreshToken) {
      await this.model('refreshToken').destroy({
        where: destroyRefreshTokenWhereQuery,
      });
    }

    await this.model('sessions').destroy({ where: { userId: userId } });

    // Save to login_history as logout.
    if (loginHistoryData) {
      await this.model('loginHistory').create(loginHistoryData);
    }

    // Inform that accepted.
    res.status(201).send({ data: { accepted: true } });
  }

  /**
   * Return currently logged in user info.
   */
  async getUserInfo(req: Request, res: Response): Promise<void> {
    const user = await this.service('auth').getUser({ userId: (req.user as any).id });
    if (!user) {
      res.status(404).send('User not found');
      return;
    }

    const { scope = [] } = res.locals.oauth.token ?? {};
    if (!Array.isArray(scope)) {
      res.status(400).send('Invalid scope');
      return;
    }

    // Sanitize user data.
    const responseUser: Record<string, any> = scope.reduce((acc, key: keyof UserAttributes) => Object.assign(acc, { [key]: user[key] }), {});
    if (scope.includes('password')) {
      responseUser.password = !!user.password;
    }
    if (scope.includes('services') && responseUser.services) {
      responseUser.services = publicServices(responseUser.services);
    }

    res.send(responseUser);
  }

  /**
   * Update user info.
   */
  async updateUserInfo(req: Request, res: Response): Promise<void> {
    // Define params.
    const userId = (req.user as any).id;
    const fields = [
      'gender',
      'phone',
      'birthday',
      'useTwoFactorAuth',
      'twoFactorType',
      'isIndividualEntrepreneur',
      'legalEntityDateRegistration',
      'address',
      'passport_series',
      'passport_number',
      'passport_issue_date',
      'passport_issued_by',
      'foreigners_document_series',
      'foreigners_document_number',
      'foreigners_document_issue_date',
      'foreigners_document_expire_date',
      'foreigners_document_issued_by',
      'foreigners_document_type',
      'id_card_number',
      'id_card_issue_date',
      'id_card_issued_by',
      'id_card_expiry_date',
      'addressStruct',
      'is_private_house',
    ];

    // The token's scope bounds what it may write (same vocabulary as the fields `getUserInfo` returns).
    const { scope = [] } = res.locals.oauth?.token ?? {};
    if (!Array.isArray(scope)) {
      res.status(400).send('Invalid scope');
      return;
    }

    // Define update query.
    let query: WhereAttributeHash<any>;
    try {
      query = this.service('user').extractUpdateUserInfoParams(req, fields, scope);
    } catch (error: any) {
      if (error instanceof ProfileScopeError) {
        this.log.save('update-user-info-scope-denied', { userId, fields: error.fields }, 'warn');
        res.status(403).send('Insufficient scope');
        return;
      }
      this.log.save('update-user-info-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(400).send(publicError(error, 'Invalid request.'));
      return;
    }

    try {
      if (query.valid) {
        const currentUser = await this.service('auth').getUser({ userId });
        query.valid = { ...currentUser?.valid, ...query.valid };
      }
      const user: any = await this.service('auth').updateUser({ userId }, query);

      const changedUser = {
        _id: user._id,
        first_name: user.first_name,
        last_name: user.last_name,
        avaUrl: user.avaUrl ?? avatarByGender(user.gender),
      };

      // Update session.
      if (req.session.passport?.user) {
        await saveSession(req, user);
      }

      res.cookie('jwt', JSON.stringify(changedUser), profileCookieOptions(req, this.config));
      res.send('ok');
    } catch (error: any) {
      this.log.save('update-user-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Turn phone two factor auth on or off with the user token (ID-09d).
   * Enabling needs a verified phone. Disabling active phone 2FA needs a fresh SMS code sent to the current phone.
   * TOTP is managed by the `/totp/*` routes only.
   */
  async setTwoFactorAuth(req: Request, res: Response): Promise<void> {
    const userId = (req.user as any).id;
    const { useTwoFactorAuth, twoFactorType, code } = req.body ?? {};

    const { scope = [] } = res.locals.oauth?.token ?? {};
    if (!Array.isArray(scope) || !(scope.includes('profile:write') || scope.includes('useTwoFactorAuth'))) {
      this.log.save('two-factor-auth-scope-denied', { userId }, 'warn');
      res.status(403).send('Insufficient scope');
      return;
    }

    const enable = [true, 'true', 1].includes(useTwoFactorAuth);
    const isBoolean = [true, 'true', 1, false, 'false', 0].includes(useTwoFactorAuth);
    const reject = (status: number, reason: string, message: string, user?: any) => {
      this.log.save(
        'two-factor-auth-rejected',
        { userId, enable, previousEnabled: !!user?.useTwoFactorAuth, previousType: user?.twoFactorType, reason },
        'warn',
      );
      res.status(status).send({ error: message });
    };

    if (!isBoolean) {
      return reject(400, 'invalid-flag', '`useTwoFactorAuth` should be a boolean.');
    }
    if (twoFactorType !== undefined && twoFactorType !== null && twoFactorType !== 'phone') {
      return reject(400, 'unsupported-type', 'Only phone two factor auth can be set here.');
    }
    if (code !== undefined && typeof code !== 'string') {
      return reject(400, 'invalid-code', '`code` should be a string.');
    }

    try {
      const user: any = await this.service('auth').getUser({ userId });
      if (!user) {
        return reject(404, 'user-not-found', 'User not found.');
      }
      const previousEnabled = !!user.useTwoFactorAuth;
      if (previousEnabled && user.twoFactorType === 'totp') {
        return reject(400, 'totp-active', 'Two factor auth by TOTP can be changed only with TOTP code.', user);
      }

      if (enable) {
        if (!user.phone || user.valid?.phone !== true) {
          return reject(400, 'phone-not-verified', 'Verify phone first.', user);
        }
      } else if (previousEnabled) {
        if (!code) {
          return reject(400, 'proof-missing', 'Confirmation code is required to disable two factor auth.', user);
        }
        if (!(await this.service('auth').consumePhoneChallenge(userId, user.phone, code))) {
          return reject(400, 'proof-invalid', 'Confirmation code is invalid.', user);
        }
      }

      const updated: any = await this.service('auth').updateUser(
        { userId },
        { useTwoFactorAuth: enable, twoFactorType: enable ? 'phone' : user.twoFactorType },
      );
      if (req.session.passport?.user && updated) {
        await saveSession(req, updated);
      }
      await this.model('userAdminAction').create({
        user_id: userId,
        data: {
          changes: { twoFactor: enable ? 'phone enabled' : 'phone disabled' },
          previous: { useTwoFactorAuth: previousEnabled, twoFactorType: user.twoFactorType },
        } as any,
        created_by: { userId } as any,
        action_type: 'update',
      });
      this.log.save('two-factor-auth-changed', { userId, enable, previousEnabled, previousType: user.twoFactorType }, 'info');
      res.send('ok');
    } catch (error: any) {
      this.log.save('two-factor-auth-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  private minimiseForClient(req: Request, user: any) {
    return minimiseUser(user, hasFullRead(req.serviceClient, getUsersReadPolicy(this.config)));
  }

  private minimiseListForClient(req: Request, users: any) {
    return Array.isArray(users) ? users.map((user) => this.minimiseForClient(req, user)) : users;
  }

  // Answers 400 and returns true when a lookup batch is bigger than the cap.
  private isBatchTooLarge(res: Response, values: unknown[]): boolean {
    const { maxBatch } = getUsersReadPolicy(this.config);
    if (values.length <= maxBatch) return false;
    res.status(400).send(`At most ${maxBatch} values are allowed per request`);
    return true;
  }

  /**
   * Get user info by phone.
   */
  async getUserInfoByPhone(req: Request, res: Response): Promise<void> {
    try {
      const phone = req.query.phone;

      if (!phone) {
        res.status(400).send('Phone is required');
        return;
      }

      const user = await this.service('auth').getUser({ phone });
      res.status(!user ? 404 : 200).send(user && this.minimiseForClient(req, user));
    } catch (error: any) {
      this.log.save('get-user-info-by-phone-error', { error: error?.message, stack: error?.stack }, 'error');
      res.status(400).send(publicError(error, 'Bad request.'));
    }
  }

  /**
   * Get user info by ID.
   */
  async getUsersInfoById(req: Request, res: Response): Promise<void> {
    try {
      let userIds = Array.isArray(req.body.id) ? req.body.id : [req.body.id];
      userIds = userIds.filter((v: any) => this.service('auth').isUserId(v));
      if (this.isBatchTooLarge(res, userIds)) return;

      const params: any = {};
      if (req.query.brief_info === 'true') {
        params.attributes = ['userId', 'email', 'phone', 'first_name', 'last_name', 'middle_name', 'ipn'];
      }

      const users = await this.service('auth').getUsersAsync({ userId: { [Op.in]: userIds } }, params);
      res.status(200).send(this.minimiseListForClient(req, users));
    } catch (error: any) {
      this.log.save('get-users-info-by-id-error', { userId: req.body.id, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Get user info by IPN.
   */
  async getUsersInfoByIpn(req: Request, res: Response): Promise<void> {
    const ipn = req.body.ipn;
    const ipnCollection = (Array.isArray(ipn) ? ipn : [ipn]).filter((v) => typeof v === 'string' && v.length > 0);

    // Check.
    if (ipnCollection.length === 0) {
      res.status(400).send([]);
      return;
    }
    if (this.isBatchTooLarge(res, ipnCollection)) return;

    try {
      const query = {
        [Op.or]: [
          { ipn: { [Op.in]: ipnCollection } },
          { edrpou: { [Op.in]: ipnCollection }, isLegal: true },
          { edrpou: { [Op.in]: ipnCollection }, isIndividualEntrepreneur: true },
        ],
      };

      const users = await this.service('auth').getUsersAsync(query);
      res.status(200).send(this.minimiseListForClient(req, users));
    } catch (error: any) {
      this.log.save('get-users-info-by-ipn-error', { ipn: req.body.ipn, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Get user info by EDRPOU.
   */
  async getUsersInfoByEdrpou(req: Request, res: Response): Promise<void> {
    const edrpou = req.body.edrpou;
    const edrpouCollection = (Array.isArray(edrpou) ? edrpou : [edrpou]).filter((v) => typeof v === 'string' && v.length > 0);

    // Check.
    if (edrpouCollection.length === 0) {
      res.status(400).send([]);
      return;
    }
    if (this.isBatchTooLarge(res, edrpouCollection)) return;

    try {
      const query = { edrpou: { [Op.in]: edrpouCollection } };
      const users = await this.service('auth').getUsersAsync(query);
      res.status(200).send(this.minimiseListForClient(req, users));
    } catch (error: any) {
      this.log.save('get-users-info-by-edrpou-error', { edrpou: req.body.edrpou, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Search users.
   */
  async searchUsers(req: Request, res: Response): Promise<void> {
    try {
      // Define params.
      const searchString = req.body.searchString;
      if (typeof searchString !== 'string' || searchString.trim() === '') {
        res.status(400).send('searchString is required');
        return;
      }
      const [lastName, firstName, middleName] = searchString.split(' ');
      let query: WhereOptions;
      if (typeof lastName !== 'undefined' && typeof firstName !== 'undefined') {
        query = {
          last_name: { [Op.iLike]: `${lastName}%` },
          first_name: { [Op.iLike]: `${firstName}%` },
        };
        if (typeof middleName !== 'undefined') {
          query['middle_name'] = { [Op.iLike]: `${middleName}%` };
        }
      } else {
        query = {
          last_name: { [Op.iLike]: `${lastName}%` },
        };
      }
      const limit = clampLimit(req.body.limit, DEFAULT_LIMIT, getUsersReadPolicy(this.config).maxLimit);
      const offset = toNonNegativeInt(req.body.offset, 0);

      const params = { offset, limit };
      const result = (await this.service('auth').getUsersWithCountAsync(query, params)) as { count: number; users: any };
      this.log.save('search-users', { client: req.serviceClient?.name, limit, offset, count: result.users.length }, 'info');
      res.header('total', result.count.toString());
      this.responseData(res, this.minimiseListForClient(req, result.users));
    } catch (error: any) {
      this.log.save('search-users-error', { error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Get users.
   */
  async getUsers(req: Request, res: Response): Promise<void> {
    try {
      // Define params.
      const {
        id,
        email,
        emailPrefix,
        phone,
        ipn,
        role,
        search,
        offset: rawOffset,
        limit: rawLimit,
      } = matchedData(req, {
        locations: ['query'],
      });
      const policy = getUsersReadPolicy(this.config);
      const limit = clampLimit(rawLimit, 20, policy.maxLimit);
      const offset = toNonNegativeInt(rawOffset, 0);
      const filterKeys = Object.entries({ id, email, emailPrefix, phone, ipn, role, search })
        .filter(([, value]) => typeof value === 'string' && value.trim() !== '')
        .map(([key]) => key);

      // A named client without full read access can't page the whole table.
      if (!filterKeys.length && !hasFullRead(req.serviceClient, policy)) {
        this.log.save('get-users-unfiltered-rejected', { client: req.serviceClient?.name }, 'warn');
        res.status(403).send('A filter is required');
        return;
      }
      if (typeof email === 'string' && email.length > 1000) {
        res.status(400).send('email is too long');
        return;
      }
      if (typeof email === 'string' && this.isBatchTooLarge(res, email.split(','))) return;
      if (typeof emailPrefix === 'string' && emailPrefix.trim() !== '' && emailPrefix.trim().length < 3) {
        res.status(400).send('emailPrefix must be at least 3 characters');
        return;
      }
      const query: WhereOptions<UserAttributes> = {};

      if (id) {
        query.userId = id;
      }

      this.service('user').parseNameForGetUsersQuery(query, search);
      this.service('user').parseEmailForGetUsersQuery(query, email);
      this.service('user').parseEmailPrefixForGetUsersQuery(query, emailPrefix);
      this.service('user').parseIpnCollectionForGetUsersQuery(query, ipn);

      if (phone) {
        query.phone = { [Op.iLike]: `%${phone}%` };
      }

      if (role) {
        query.role = { [Op.iLike]: `%${role}%` };
      }

      const params = { offset, limit, order: [['createdAt', 'desc']] };
      const result: any = await this.service('auth').getUsersWithCountAsync(query, params);
      this.log.save('get-users', { client: req.serviceClient?.name, filterKeys, limit, offset, count: result.users.length }, 'info');
      res.header('total', result.count);
      this.responseData(res, this.minimiseListForClient(req, result.users));
    } catch (error: any) {
      this.log.save('get-users-error', { error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Find user by ID.
   */
  async findUserById(req: Request, res: Response): Promise<void> {
    try {
      const user = await this.service('auth').getUser({ userId: req.params.id });
      res.status(200).send(this.minimiseForClient(req, user));
    } catch (error: any) {
      this.log.save('find-user-by-id-error', { userId: req.params.id, error: error.message, stack: error.stack }, 'error');
      res.status(404).send('User not found');
    }
  }

  /**
   * Logout by user ID.
   */
  async logoutByUserId(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.params.id;

      if (typeof userId !== 'string' || !this.service('auth').isUserId(userId)) {
        res.status(400).send('Invalid user ID');
        return;
      }

      const loginHistoryData = prepareLoginHistoryData(req, {
        actionType: 'logout',
      });

      await this.model('accessToken').destroy({ where: { userId: userId } });
      await this.model('refreshToken').destroy({ where: { userId: userId } });
      await this.model('sessions').destroy({ where: { userId: userId } });

      // Save to login_history as logout.
      if (loginHistoryData) {
        await this.model('loginHistory').create(loginHistoryData);
      }

      // Inform that accepted.
      res.status(201).send({ data: { accepted: true } });
    } catch (error: any) {
      this.log.save('logout-by-user-id-error', { userId: req.params.id, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Log off user.
   */
  async logOff(req: Request, res: Response): Promise<void> {
    let { forward } = matchedData(req, {
      locations: ['query'],
    });

    try {
      const userSession = req.session.passport?.user;
      if (!userSession) {
        res.status(401).send('Unauthorized');
        return;
      }

      let query = { userId: userSession.userId };
      this.log.save('log-off', { query, service: req.params.service }, 'info');

      const user = await this.service('auth').getUser(query);
      if (!user) {
        res.status(404).send('User not found');
        return;
      }

      await this.service('auth').removeServiceFromUserAsync({
        provider: req.params.service,
        userId: userSession.userId,
      });

      // Only local paths or exact registered client redirect URIs are allowed; anything else goes to `/`.
      const registeredRedirectUris = await this.service('auth').getRegisteredRedirectUris();
      res.redirect(resolveSafeRedirect(forward, registeredRedirectUris));
    } catch (error: any) {
      this.log.save(
        'log-off-error',
        {
          userId: req.session.passport?.user,
          error: error.message,
          stack: error.stack,
        },
        'error',
      );
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Retired endpoint: phone verification requires a POST with an SMS code. Does not modify anything.
   */
  async setValidPhone(_req: Request, res: Response): Promise<void> {
    res.status(410).send({ error: 'Use POST /user/info/phone/confirm with a valid SMS code.' });
  }

  /**
   * Send an SMS code bound to the authenticated user and the candidate phone.
   */
  async sendPhoneConfirmation(req: Request, res: Response): Promise<void> {
    const userId = (req.user as any).id;
    const { phone } = req.body ?? {};
    if (typeof phone !== 'string' || !phone.trim()) {
      res.status(400).send({ error: 'Phone is required.' });
      return;
    }

    try {
      if (!(await this.service('auth').consumeSendQuota('phone', phone, req.ip ?? req.socket?.remoteAddress))) {
        res.status(429).send({ error: 'Too many requests. Please try again later.' });
        return;
      }
      res.send(await this.service('auth').sendPhoneConfirmCode(phone, userId));
    } catch (error: any) {
      this.log.save('send-user-phone-confirmation-error', { userId, error: error.message }, 'error');
      res.status(500).send({ error: 'Unable to send phone confirmation code.' });
    }
  }

  /**
   * Verify the phone with the SMS code issued to this user for exactly this phone.
   */
  async confirmPhone(req: Request, res: Response): Promise<void> {
    const userId = (req.user as any).id;
    try {
      const updatedUser = await this.service('auth').confirmUserPhone(userId, req.body?.phone, req.body?.code);
      if (!updatedUser) {
        res.status(400).send({ error: 'Invalid phone confirmation code.' });
        return;
      }
      if (req.session.passport?.user?.userId === updatedUser.userId) await saveSession(req, updatedUser);
      res.send(updatedUser);
    } catch (error: any) {
      this.log.save('confirm-user-phone-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(500).send({ error: 'Unable to confirm phone.' });
    }
  }

  /**
   * Subscribe to promo.
   */
  async promoSubscribe(req: Request, res: Response): Promise<void> {
    try {
      const { email, phone } = matchedData(req, {
        locations: ['query'],
      });

      if (!email && !phone) {
        res.status(400).send({ errorCode: 400, error: 'Empty query' });
        return;
      }

      let redirectUri = this.config.oauth.defaults.redirect_uri;
      if (Array.isArray(redirectUri)) {
        redirectUri = redirectUri[0];
      }
      const client = await this.service('auth').getClientByRedirectUri(redirectUri);

      if (!client) {
        res.status(400).send({ errorCode: 400, error: 'Default client not found' });
        return;
      }

      // Same redirect for registered and unknown addresses, so the endpoint is not an account-existence oracle.
      // The authorise flow itself decides between sign-in and sign-up.
      let query = `client_id=${encodeURIComponent(client.clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=subscriptions`;
      if (email) {
        query += `&user[email]=${encodeURIComponent(email)}`;
      }
      res.redirect(`/authorise?${query}`);
    } catch (error: any) {
      this.log.save('promo-subscribe-error', { error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Cleanup confirmation code.
   */
  async clearConfCode(req: Request, res: Response): Promise<void> {
    try {
      const { code } = matchedData(req, { locations: ['body', 'query'] });
      await this.service('auth').removeConfirmCode({ code });
      res.send('');
    } catch (error: any) {
      this.log.save('clear-conf-code-error', { error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Send confirmation code to new email.
   */
  async sendToNewEmailCode(req: Request, res: Response): Promise<void> {
    try {
      let { email } = matchedData(req, {
        locations: ['body', 'query'],
      });
      email = email.toLowerCase();

      if (!(await this.service('auth').consumeSendQuota('email', email, req.ip ?? req.socket?.remoteAddress))) {
        res.status(429).send({ error: 'Too many requests. Please try again later.' });
        return;
      }

      // Delete old confirmation code.
      await this.service('auth').removeConfirmCode({ email });

      // Define test confirmation code if exist.
      const testConfirmations = this.config.testConfirmations?.codes ?? [];
      let testCodeObj: any;
      testConfirmations.forEach((v: any) => {
        if (v.emails?.includes(email)) testCodeObj = v;
      });

      let randomCode = testCodeObj?.confirmationCode ?? this.service('auth').generatePinCode();

      const ttlMinutes = this.config.confirmCode?.ttlMinutes ?? 60;
      const expiresIn = new Date(Date.now() + ttlMinutes * 60 * 1000);

      await this.service('auth').removeConfirmCode({ email });
      await this.service('auth').saveConfirmCodeAsync({
        email,
        code: randomCode,
        counter: 0,
        expiresIn,
      });

      let { confirmCodeEmailTemplate = '{{code}}', confirmCodeEmailChangeHeader = 'Email Confirmation' } = this.config;

      const confirmCodeEmailText = confirmCodeEmailTemplate.replace('{{code}}', randomCode);
      if (!testCodeObj) {
        await this.service('notify').sendMail(email, confirmCodeEmailText, confirmCodeEmailChangeHeader);
      }
      res.send();
    } catch (error: any) {
      this.log.save('send-to-new-email-code-error', { error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Check email.
   */
  async checkEmail(req: Request, res: Response): Promise<void> {
    let { email } = matchedData(req, { locations: ['query'] });
    email = email.toLowerCase();

    const query = Sequelize.where(Sequelize.fn('lower', Sequelize.col('email')), email);
    let isExist = false;
    const isAllowed = true;

    this.log.save('check-email-get-user-request', { query }, 'info');

    try {
      const user = await this.service('auth').getUser(query);

      this.log.save('check-email-get-user-response', { query }, 'info');

      // Check if user exists in the id database.
      isExist = !!user;
    } catch (error: any) {
      this.log.save('check-email-get-user-error', { query, error: error?.message }, 'error');
    }

    this.log.save('check-email-response', { query, isAllowed, isExist }, 'info');
    this.responseData(res, { isExist, isAllowed });
  }

  /**
   * Set new email.
   */
  async setToNewEmail(req: Request, res: Response): Promise<void> {
    let { email, code_email: emailCode, code_phone: phoneCode } = matchedData(req, { locations: ['body', 'query'] });
    email = email.toLowerCase();

    let user;
    try {
      user = await this.service('auth').getUser({ userId: (req.user as any).id });
    } catch (error: any) {
      this.log.save('set-to-new-email-get-user-error', { userId: (req.user as any).id, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
      return;
    }

    if (!user) {
      res.status(404).send('User not found');
      return;
    }

    try {
      // For cases with additional phone confirmation.
      if (phoneCode) {
        const confirmCode = await this.service('auth').getValidConfirmCode({
          phone: user.phone,
          code: phoneCode,
        });

        if (confirmCode) {
          await this.service('auth').removeConfirmCode({ phone: user.phone! });
        } else {
          await this.service('auth').incrementConfirmCodeCounterAsync({
            phone: user.phone,
          });
          throw new HttpError(400, 'Invalid phone confirmation code.');
        }
      }

      const confirmCode = await this.service('auth').getValidConfirmCode({
        email,
        code: emailCode,
      });
      if (confirmCode) {
        await this.service('auth').removeConfirmCode({ email });
      } else {
        await this.service('auth').incrementConfirmCodeCounterAsync({ email });
        throw new HttpError(400, 'Invalid email confirmation code.');
      }
    } catch (err) {
      this.log.save('set-to-new-email-check-code-error', { email, error: (err as any)?.message }, 'error');
      res.status(400).send({ error: 'Invalid confirmation code.' });
      return;
    }

    try {
      const updatedUser = await this.service('auth').updateUser({ userId: (req.user as any).id }, { email, valid: { ...user.valid, email: true } });

      // TODO: Deprecate
      await this.model('userOldData').create({
        userId: user.userId,
        oldEmail: user.email,
      });

      res.send(updatedUser);
    } catch (error: any) {
      this.log.save('set-to-new-email-update-user-error', { userId: (req.user as any).id, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
    }
  }

  /**
   * Check phone confirmation code.
   */
  async checkPhoneConfirmationCode(req: Request, res: Response): Promise<void> {
    const { phone, code_phone: code } = matchedData(req, { locations: ['body', 'query'] });

    try {
      const codeEntity: any = await this.service('auth').getValidConfirmCode({
        phone,
        code,
      });

      if (!codeEntity?.code) {
        await this.service('auth').incrementConfirmCodeCounterAsync({ phone });
        throw new HttpError(400, 'Invalid phone confirmation code.');
      }
      await this.service('auth').removeConfirmCode({ phone: phone! });

      res.status(200).send({ isCodeConfirmed: true });
    } catch (error: any) {
      this.log.save('user-controller|check-phone-confirmation-code|error', error.message, 'error');
      res.status(isPublicError(error) ? 400 : 500).send({ isCodeConfirmed: false, error: publicError(error) });
    }
  }

  /**
   * Check email confirmation code.
   */
  async checkEmailConfirmationCode(req: Request, res: Response): Promise<void> {
    const { email, code_email: code } = matchedData(req, { locations: ['body', 'query'] });

    try {
      const codeEntity: any = await this.service('auth').getValidConfirmCode({ email, code });

      {
        const { code } = codeEntity ?? {};
        if (!code) {
          await this.service('auth').incrementConfirmCodeCounterAsync({ email });
          throw new HttpError(400, 'Invalid email confirmation code.');
        }

        await this.service('auth').removeConfirmCode({ email });
      }
    } catch (error: any) {
      this.log.save('user-controller|check-email-confirmation-code|error', error.message, 'error');
      res.status(isPublicError(error) ? 400 : 500).send({ isCodeConfirmed: false, error: publicError(error) });
      return;
    }

    res.status(200).send({ isCodeConfirmed: true });
  }

  /**
   * Update user Onboarding.
   */
  async updateUserOnboarding(req: Request, res: Response): Promise<void> {
    const { userId, onboardingTaskId, needOnboarding } = req.body;
    if (!userId) {
      res.status(400).send('User ID is required');
      return;
    }

    let user: any;
    try {
      user = await this.service('auth').updateUser({ userId }, { onboardingTaskId, needOnboarding });
    } catch (error: any) {
      this.log.save('update-user-onboarding-get-user-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(500).send(publicError(error));
      return;
    }

    if (!user) {
      res.status(404).send('User not found');
      return;
    }

    const changedUser: any = {
      _id: user._id,
      first_name: user.first_name,
      last_name: user.last_name,
      avaUrl: user.avaUrl ?? avatarByGender(user.gender),
    };

    await saveSession(req, user);

    res.cookie('jwt', JSON.stringify(changedUser), profileCookieOptions(req, this.config));
    res.send('ok');
  }

  /**
   * Update user by ID.
   */
  async updateUserInfoById(req: Request, res: Response): Promise<void> {
    const userId = req.params.id;
    if (typeof userId !== 'string') {
      res.status(400).send('Invalid user ID');
      return;
    }

    const fieldMap: Record<string, keyof UserAttributes> = {
      email: 'email',
      phone: 'phone',
      role: 'role',
      gender: 'gender',
      birthday: 'birthday',
      isIndividualEntrepreneur: 'isIndividualEntrepreneur',
      legalEntityDateRegistration: 'legalEntityDateRegistration',
      address: 'address',
      passportSeries: 'passport_series',
      passportNumber: 'passport_number',
      passportIssueDate: 'passport_issue_date',
      passportIssuedBy: 'passport_issued_by',
      foreignersDocumentSeries: 'foreigners_document_series',
      foreignersDocumentNumber: 'foreigners_document_number',
      foreignersDocumentIssueDate: 'foreigners_document_issue_date',
      foreignersDocumentExpireDate: 'foreigners_document_expire_date',
      foreignersDocumentIssuedBy: 'foreigners_document_issued_by',
      foreigners_document_type: 'foreigners_document_type',
      idCardNumber: 'id_card_number',
      idCardIssueDate: 'id_card_issue_date',
      idCardIssuedBy: 'id_card_issued_by',
      idCardExpiryDate: 'id_card_expiry_date',
      addressStruct: 'addressStruct',
      onboardingTaskId: 'onboardingTaskId',
      needOnboarding: 'needOnboarding',
      isActive: 'isActive',
      isPrivateHouse: 'is_private_house',
      useTwoFactorAuth: 'useTwoFactorAuth',
      twoFactorType: 'twoFactorType',
    };

    // Named service clients are gated (KS-24). The legacy shared secret keeps its behaviour while it is allowed.
    const namedClient = req.serviceClient && !req.serviceClient.legacy ? req.serviceClient : undefined;
    if (namedClient) {
      const rejection = checkNamedClientUpdate(req.body, namedClient, this.config.roles);
      if (rejection) {
        this.log.save('update-user-info-rejected', { userId, client: namedClient.name, reason: rejection.message }, 'warn');
        res.status(rejection.status).send(rejection.message);
        return;
      }
    }

    const data: Partial<UserAttributes> = {};
    for (const [key, value] of Object.entries(fieldMap).filter(([key]) => typeof req.body[key] !== 'undefined')) {
      data[value] = req.body[key];
    }

    let user;
    try {
      user = await this.service('auth').getUser({ userId });
    } catch (error: any) {
      this.log.save('update-user-info-get-user-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(404).send('User not found');
      return;
    }

    if (data.addressStruct && Object.values(data.addressStruct).length) {
      const validationError = this.service('user').validateAddressStruct(data);
      if (validationError) {
        res.status(400).send(validationError);
        return;
      }
    } else {
      data.addressStruct = user.addressStruct;
    }

    // A changed email is not verified (GI-06). Named clients cannot send an email, so this covers the legacy shared secret.
    const normalizeEmail = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
    if (typeof data.email !== 'undefined' && normalizeEmail(data.email) !== normalizeEmail(user.email)) {
      data.valid = { phone: false, ...user.valid, email: false };
    }

    // Same for a changed phone (KS-32): the legacy shared secret can send one, and it must be confirmed again.
    const normalizePhone = (value: unknown) => (typeof value === 'string' ? value.replace(/[\s()-]/g, '') : value);
    if (typeof data.phone !== 'undefined' && normalizePhone(data.phone) !== normalizePhone(user.phone)) {
      data.valid = { email: false, ...user.valid, ...data.valid, phone: false };
    }

    try {
      const updatedUser: any = await this.service('auth').updateUser({ userId }, data);

      // Save in history blocking/unblocking of user.
      const createdBy = namedClient ? buildNamedClientAuthor(namedClient, req.body.updateInitiator) : req.body.updateInitiator;
      if (updatedUser.isActive !== user.isActive) {
        await this.model('userAdminAction').create({
          user_id: userId,
          data: updatedUser,
          created_by: createdBy,
          action_type: user.isActive ? 'block' : 'unblock',
        });
      }

      if (namedClient) {
        // Audit the other privileged changes and cut the target user off. The caller session is never touched.
        const changedFields = changedPrivilegedFields(req.body).filter((field) => field !== 'isActive');
        if (changedFields.length) {
          await this.model('userAdminAction').create({
            user_id: userId,
            data: {
              changes: Object.fromEntries(changedFields.map((field) => [field, req.body[field]])),
              previous: Object.fromEntries(changedFields.map((field) => [field, (user as any)[field]])),
            } as any,
            created_by: createdBy,
            action_type: 'update',
          });
        }
        if (changedFields.length || (updatedUser.isActive === false && user.isActive !== false)) {
          await this.service('auth').revokeUserAccess(userId, { ignoreCacheErrors: true });
        }
      }

      res.send('ok');
    } catch (error: any) {
      this.log.save('update-user-info-update-user-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(isPublicError(error) ? 400 : 500).send(publicError(error));
    }
  }

  /**
   * Prepare user.
   */
  async prepareUser(req: Request, res: Response): Promise<void> {
    const { name, surname, middlename, ipn, email, edrpou } = req.body;
    this.log.save('prepare-user', { email, ipn, edrpou }, 'info');

    const userCode = calculateUserCode(ipn, edrpou);

    // Check if user exist by ipn.
    let userInfoByIpn;
    try {
      userInfoByIpn = await this.model('user')
        .findOne({ where: { ipn: userCode } })
        .then((row) => row?.dataValues);
    } catch (error: any) {
      this.log.save('prepare-user-get-user-error', { userCode, error: error.message, stack: error.stack }, 'error');
      this.responseError(res, "Can't get user info by ipn.");
      return;
    }

    // Check if user exist by email.
    let userInfoByMail;
    try {
      userInfoByMail = await this.model('user')
        .findOne({ where: { email } })
        .then((row) => row?.dataValues);
    } catch (error: any) {
      this.log.save('prepare-user-get-user-error', { email, error: error.message, stack: error.stack }, 'error');
      this.responseError(res, "Can't get user info by email.");
      return;
    }

    // Create user if not exists.
    if (!userInfoByIpn) {
      let newUser: any;
      try {
        newUser = await this.model('user').create({
          ipn: userCode,
          first_name: name,
          last_name: surname,
          middle_name: middlename,
        });
      } catch (error: any) {
        this.log.save('prepare-user-create-user-error', { error: error?.message, stack: error?.stack }, 'error');
        return this.responseError(res, "Can't create new user in User table.");
      }
      if (!newUser?.userId) {
        return this.responseError(res, 'Error creating new user.');
      }
      const newUserId = newUser.userId;
      const newUserIpn = newUser.ipn;

      // Create empty object in Services table.
      let newUserServices: any;
      try {
        newUserServices = await this.model('userServices').create({
          userId: newUserId,
          provider: PREPARE_USER_PROVIDER,
          provider_id: newUserIpn,
          data: {},
        });
      } catch (error: any) {
        this.log.save('prepare-user-create-user-services-error', { error: error?.message, stack: error?.stack }, 'error');
        return this.responseError(res, "Can't create new user services.");
      }
      if (!newUserServices?.userId) {
        return this.responseError(res, 'Error creating new user.');
      }

      return this.responseData(res, {
        userExist: false,
        userId: newUserId,
        email: newUser.email,
        firstName: newUser.first_name,
        lastName: newUser.last_name,
        middleName: newUser.middle_name,
        ipn: newUserIpn,
      });
    }

    if (userInfoByIpn && (!userInfoByMail || userInfoByMail.userId !== userInfoByIpn.userId)) {
      return this.responseData(res, {
        userExist: true,
        isMailDifferent: true,
        userId: userInfoByIpn.userId,
        email: userInfoByIpn.email,
        firstName: userInfoByIpn.first_name,
        lastName: userInfoByIpn.last_name,
        middleName: userInfoByIpn.middle_name,
        ipn: userInfoByIpn.ipn,
      });
    }

    return this.responseData(res, {
      userExist: true,
      userId: userInfoByIpn.userId,
      email: userInfoByIpn.email,
      firstName: userInfoByIpn.first_name,
      lastName: userInfoByIpn.last_name,
      middleName: userInfoByIpn.middle_name,
      ipn: userInfoByIpn.ipn,
    });
  }

  async setPassword(req: Request, res: Response): Promise<void> {
    const userId = req.body.userId;
    const serviceName = req.serviceClient?.name ?? 'unknown';
    const allowAdminSet = this.config.passwordManager?.allowAdminSet !== false;

    // The route never creates or re-enables a local login when the local provider is off.
    if (!this.config.auth_providers?.local?.isEnabled) {
      res.status(404).send({ error: 'Local authentication is disabled' });
      return;
    }

    // The email is never taken from the request: it must already be a verified property of the user.
    if (req.body.email !== undefined) {
      res.status(400).send({ error: '`email` is not accepted' });
      return;
    }
    if (typeof userId !== 'string' || !userId) {
      res.status(400).send({ error: '`userId` is required' });
      return;
    }

    try {
      // Make sure that the user exists.
      const user = await this.model('user')
        .findOne({ where: { userId } })
        .then((row) => row?.dataValues);
      if (!user) {
        this.log.save('set-password-error|user-not-found', { userId, service: serviceName });
        res.status(404).send({ error: 'User not found' });
        return;
      }
      if (!user.email) {
        res.status(400).send({ error: 'User has no email' });
        return;
      }

      const service = await this.model('userServices')
        .findOne({ where: { userId, provider: 'local' } })
        .then((row) => row?.dataValues);
      const passwordManager = this.service('passwordManager');
      const { password: _oldHash, ...currentData } = (service?.data ?? {}) as any;
      // Keep the other keys, drop any outstanding reset token.
      delete currentData.resetPasswordToken;
      delete currentData.resetPasswordTokenHash;
      delete currentData.resetPasswordTokenExpireAt;
      const oldPasswords = currentData.oldPasswords ?? [];

      let mode: 'password' | 'reset-email';
      let newData: Record<string, any>;
      let token: string | undefined;

      if (allowAdminSet) {
        // Validate password.
        const password = req.body.password;
        if (!password) {
          this.log.save('set-password-error|password-required', { userId, service: serviceName });
          res.status(400).send({ error: '`password` is required' });
          return;
        }
        const { strong, reason } = passwordManager.isStrongPassword(password);
        if (!strong) {
          this.log.save('set-password-error|weak-password', { userId, service: serviceName, reason });
          res.status(400).send({ error: reason });
          return;
        }
        mode = 'password';
        newData = {
          ...currentData,
          password: await bcrypt.hash(password, HASHING_SALT_ROUNDS),
          isChangeRequired: true, // raise the flag for the user to change the password on login
          oldPasswords,
        };
      } else {
        // A caller-chosen password is not accepted: issue a single-use reset token, delivered to the user's email only.
        if (req.body.password !== undefined) {
          res.status(400).send({ error: '`password` is not accepted' });
          return;
        }
        if (!service) {
          res.status(409).send({ error: 'User has no local login' });
          return;
        }
        const { isForgotPasswordEnabled, resetPasswordUrl } = this.config.auth_providers.local;
        if (!isForgotPasswordEnabled || !resetPasswordUrl) {
          res.status(409).send({ error: 'Password reset is not configured' });
          return;
        }
        const { resetPasswordTokenExpiration = 3600 } = this.config.auth_providers.local;
        mode = 'reset-email';
        token = passwordManager.generateSecureToken();
        newData = {
          ...currentData,
          ...(_oldHash ? { password: _oldHash } : {}),
          resetPasswordTokenHash: passwordManager.hashToken(token),
          resetPasswordTokenExpireAt: Date.now() + resetPasswordTokenExpiration * 1000,
        };
      }

      // Store the credentials and revoke every session, code and token issued before, in one transaction.
      const changed = await this.service('auth').updateLocalPassword(userId, newData, { providerId: user.email });
      if (!changed) throw new Error('Unable to update local credentials');

      await this.model('userAdminAction').create({
        user_id: userId,
        data: { action: 'password-set', mode } as any,
        created_by: { service: serviceName } as any,
        action_type: 'update',
      });

      if (token) {
        const {
          resetPasswordSubject = DEFAULT_RESET_PASSWORD_SUBJECT,
          resetPasswordBody = DEFAULT_RESET_PASSWORD_BODY,
          resetPasswordUrl,
        } = this.config.auth_providers.local;
        const link = `${resetPasswordUrl}?${new URLSearchParams({ token, email: user.email }).toString()}`;
        await this.service('notify').sendMail(user.email, resetPasswordBody.replace('{{link}}', link), resetPasswordSubject);
      }

      this.log.save('set-password-success', { userId, service: serviceName, mode });
      res.send({ success: true });
    } catch (error: any) {
      this.log.save('set-password-error', { userId, error: error.message, stack: error.stack }, 'error');
      res.status(500).send({ error: 'Internal server error' });
    }
  }

  /**
   * Create a bare minimum user with a local provider.
   */
  async createUserLocal(req: Request, res: Response): Promise<void> {
    try {
      // Extract the field values from request body
      const { email, password, firstName, middleName, lastName, needOnboarding, onboardingTaskId, isChangeRequired = true } = req.body;

      // Validate mandatory fields
      if (!email) {
        res.status(400).send({ error: '`email` is required.' });
        return;
      }
      if (!password) {
        res.status(400).send({ error: '`password` is required.' });
        return;
      }
      if (!firstName) {
        res.status(400).send({ error: '`firstName` is required.' });
        return;
      }
      if (!lastName) {
        res.status(400).send({ error: '`lastName` is required.' });
        return;
      }

      // Make sure that the password is strong enough
      const { strong, reason } = this.service('passwordManager').isStrongPassword(password);
      if (!strong) {
        this.log.save('local-user-create|weak-password', { email, reason }, 'info');
        res.status(400).send({ error: reason });
        return;
      }

      // Do not allow duplicate emails
      const existingUser = await this.model('user')
        .findOne({ where: { email } })
        .then((row) => row?.dataValues);
      if (existingUser) {
        this.log.save('local-user-create|user-exists', { email }, 'info');
        res.status(400).send({ error: 'User with this email already exists.' });
        return;
      }

      // Generate a placeholder IPN with a special prefix and a random alphanumeric suffix
      const ipn = '#' + generateRandomBase36(10);

      // Create the user profile
      const user = await this.model('user')
        .create({
          ipn,
          email,
          first_name: firstName,
          middle_name: middleName,
          last_name: lastName,
          provider: 'local',
          userIdentificationType: 'email',
          needOnboarding: !!needOnboarding,
          onboardingTaskId: onboardingTaskId ?? undefined,
        })
        .then((row) => row?.dataValues);

      // Create the local service record with a password hash
      const passwordHash = await this.service('passwordManager').hashPassword(password);
      await this.model('userServices').create({
        userId: user.userId,
        provider: 'local',
        provider_id: user.email!,
        data: { password: passwordHash, oldPasswords: [], isChangeRequired },
      });

      this.log.save('local-user-create|success', { userId: user.userId, email, firstName, middleName, lastName }, 'info');
      res.status(201).send({ success: true, userId: user.userId });
    } catch (error) {
      this.log.save('local-user-create|error', { error }, 'error');
      res.status(400).send({ error: 'Invalid request.' });
    }
  }

  /**
   * A method to erase personal data of a user.
   */
  async deleteUser(req: Request, res: Response): Promise<void> {
    // Check if route is available.
    if (this.config.enabledDeleteUser !== true) {
      return this.responseError(res, 'Delete user route is not available', 400);
    }

    const userId = req.body?.userId;

    if (!userId) {
      return this.responseError(res, 'User ID is required', 400);
    }

    const user = await this.model('user')
      .findOne({ where: { userId } })
      .then((row) => row?.dataValues);
    if (!user) {
      return this.responseError(res, 'User not found', 404);
    }

    try {
      // Remove personal data from the user record.
      await this.model('user').update(
        {
          email: null,
          password: null,
          first_name: null,
          last_name: null,
          middle_name: null,
          birthday: null,
          address: null,
          avaUrl: null,
          status: null,
          phone: null,
          valid: { phone: false, email: false },
          gender: null,
          provider: null,
          ipn: null,
          edrpou: null,
          role: 'individual',
          isLegal: false,
          isIndividualEntrepreneur: false,
          companyName: null,
          companyUnit: null,
          legalEntityDateRegistration: null,
          useTwoFactorAuth: false,
          twoFactorType: null,
          lockUserInfo: null,
          userIdentificationType: 'unknown',
          passport_series: null,
          passport_number: null,
          passport_issue_date: null,
          passport_issued_by: null,
          foreigners_document_series: null,
          foreigners_document_number: null,
          foreigners_document_issue_date: null,
          foreigners_document_expire_date: null,
          foreigners_document_issued_by: null,
          foreigners_document_type: {},
          id_card_number: null,
          id_card_issue_date: null,
          id_card_expiry_date: null,
          id_card_issued_by: null,
          onboardingTaskId: null,
          needOnboarding: false,
          addressStruct: {},
          isActive: false,
          is_private_house: false,
        } as any,
        { where: { userId } },
      );

      // Remove personal data from user's login history.
      await this.model('loginHistory').update({ user_name: '' }, { where: { user_id: userId } });

      // Delete all sessions, services, and clients-users records.
      await this.model('sessions').destroy({ where: { userId } });
      await this.model('userServices').destroy({ where: { userId } });
      await this.model('clientUser').destroy({ where: { userId } });

      const redis = this.service('redis');
      if (redis.isEnabled) {
        const tokens = await this.model('accessToken')
          .findAll({ where: { userId } })
          .then((rows) => rows.map((row) => row.dataValues));

        await Promise.all(tokens.map(({ accessToken }) => redis.delete(getTaskTokenCacheKey(accessToken))));
      }

      await this.model('accessToken').destroy({ where: { userId: userId } });
      await this.model('refreshToken').destroy({ where: { userId: userId } });

      this.log.save('delete-user|success', { userId });
      res.status(200).send({ success: true });
    } catch (error) {
      this.log.save('delete-user|error', { error }, 'error');
      res.status(400).send({ error: 'Invalid request.' });
    }
  }

  /**
   * Middleware to check if the forgot password feature is enabled.
   */
  async checkForgotPasswordConfig(req: Request, res: Response, next: NextFunction): Promise<void> {
    const config = this.config.auth_providers.local;
    if (!config?.isEnabled || !config?.isForgotPasswordEnabled) {
      res.status(405).send({ error: 'Method not allowed.' });
      return;
    }

    next();
  }

  /**
   * Sends a request to reset the password.
   */
  async forgotPassword(req: Request, res: Response): Promise<void> {
    const config = this.config.auth_providers.local;

    this.log.save('forgot-password-request', { email: req.body?.email }, 'info');

    // Validate the request parameters
    const { email } = req.body;
    if (!email) {
      res.status(400).send({ error: 'missing-email', message: '`email` is required.' });
      return;
    }
    if (!validateEmail(email)) {
      res.status(400).send({ error: 'invalid-email', message: 'Invalid email format.' });
      return;
    }

    try {
      // Limit reset mails per address and per source, whether or not the account exists (no enumeration signal).
      if (!(await this.service('auth').consumeSendQuota('email', email, req.ip ?? req.socket?.remoteAddress))) {
        res.status(429).send({ error: 'Too many requests. Please try again later.' });
        return;
      }

      const localService = await this.model('userServices')
        .findOne({
          where: { provider: 'local', provider_id: email },
        })
        .then((row) => row?.dataValues);

      if (localService) {
        const {
          resetPasswordSubject = DEFAULT_RESET_PASSWORD_SUBJECT,
          resetPasswordBody = DEFAULT_RESET_PASSWORD_BODY,
          resetPasswordUrl,
          resetPasswordTokenExpiration = 3600,
        } = config;

        // Update the service record: store only the token digest; a new request replaces (invalidates) any outstanding token.
        const token = this.service('passwordManager').generateSecureToken();
        delete (localService.data as any).resetPasswordToken; // Legacy plaintext token.
        (localService.data as any).resetPasswordTokenHash = this.service('passwordManager').hashToken(token);
        (localService.data as any).resetPasswordTokenExpireAt = Date.now() + resetPasswordTokenExpiration * 1000;
        await this.model('userServices').update({ data: localService.data }, { where: { id: localService.id } });

        // Generate the email data
        const queryParams = new URLSearchParams({ token, email });
        const resetPasswordLink = `${resetPasswordUrl}?${queryParams.toString()}`;
        const body = resetPasswordBody.replace('{{link}}', resetPasswordLink);

        // Send email
        await this.service('notify').sendMail(email, body, resetPasswordSubject);

        this.log.save('forgot-password-email-sent', { email, userId: localService.userId }, 'info');
      } else {
        this.log.save('forgot-password-email-not-sent', { email, message: 'User not found' }, 'info');

        // Simulate a delay to prevent email enumeration
        await delay(Math.floor(Math.random() * 100) + 50);
      }

      // Return success even if the user doesn't exist to prevent email enumeration
      res.status(200).send({ success: true });
    } catch (error: any) {
      this.log.save('forgot-password-get-service-error', { email, error: error.message, stack: error.stack }, 'error');
      res.status(500).send({ error: 'internal-server-error', message: 'Internal server error.' });
    }
  }

  /**
   * Obtain an authorized user's JWT signed with the application secret.
   */
  async getUserJwt(req: Request, res: Response): Promise<void> {
    // Make sure that a valid OAuth2 access token is provided either in query, or in the request context.
    const accessToken = req.query.access_token || res.locals?.oauth?.token?.accessToken;
    if (!accessToken) {
      this.log.save('get-user-jwt|error', { error: 'Access token is not defined.' }, 'error');
      res.status(400).send({ error: 'Unauthorized' });
      return;
    }

    // Make sure that the JWT secret is defined in the configuration.
    const jwtSecret = this.config?.jwt?.secret;
    if (!jwtSecret) {
      this.log.save('get-user-jwt|error', { error: 'JWT secret is not defined in the configuration.' }, 'error');
      res.status(405).send({ error: 'Method not allowed' });
      return;
    }

    // The JWT expiration time in seconds (must be short).
    const jwtExpiresIn = this.config?.jwt?.expiresIn ?? DEFAULT_JWT_EXPIRATION_TIME;

    // Expect that userId is already set by authorization middleware.
    const userId = (req.user as any).id;
    if (!userId) {
      this.log.save('get-user-jwt|error', { error: 'User ID is not defined.' }, 'error');
      res.status(401).send({ error: 'Unauthorized' });
      return;
    }

    // Sign the JWT with the user ID and the access token (note: no refresh token, so it can't be reused later).
    const token = jwt.sign({ userId, authTokens: { accessToken } }, jwtSecret, { expiresIn: jwtExpiresIn });
    res.send({ token });
  }

  /**
   * A method to reset the password using a token.
   */
  async passwordReset(req: Request, res: Response): Promise<void> {
    const { email, token, password } = req.body;
    if (!email || !token || !password) {
      res.status(400).send({ error: 'missing-parameters', message: 'Invalid request parameters.' });
      return;
    }
    if (!validateEmail(email)) {
      res.status(400).send({ error: 'invalid-email', message: 'Invalid email format.' });
      return;
    }

    const { strong, reason } = this.service('passwordManager').isStrongPassword(password);
    if (!strong) {
      res.status(400).send({ error: 'weak-password', message: reason });
      return;
    }

    try {
      const localService = await this.model('userServices')
        .findOne({
          where: { provider: 'local', provider_id: email },
        })
        .then((row) => row?.dataValues);

      // Report user error if the service record doesn't exist
      if (!localService) {
        res.status(400).send({ error: 'invalid-token', message: 'Invalid token.' });
        return;
      }

      // Report user error if the token is invalid or expired
      const { resetPasswordTokenHash, resetPasswordTokenExpireAt } = localService.data as any;
      if (
        !this.service('passwordManager').verifyToken(token, resetPasswordTokenHash) ||
        typeof resetPasswordTokenExpireAt !== 'number' ||
        Date.now() > resetPasswordTokenExpireAt
      ) {
        res.status(400).send({ error: 'invalid-token', message: 'Invalid token.' });
        return;
      }

      // Make sure that the password was not used before
      const oldPasswords = (localService.data as any).oldPasswords ?? [];
      const isPasswordInOldPasswords = oldPasswords.some((hash: string) => this.service('passwordManager').verifyPasswordSync(password, hash));
      if (isPasswordInOldPasswords) {
        res.status(400).send({
          error: 'old-password',
          message: 'New password cannot be the same as any of the older passwords.',
        });
        return;
      }

      // Hash the new password
      const passwordHash = await this.service('passwordManager').hashPassword(password);
      (localService.data as any).password = passwordHash;

      // Keep only the latest `rememberLastPassword` password hashes
      oldPasswords.push(passwordHash);
      oldPasswords.splice(this.service('passwordManager').rememberLastPassword, oldPasswords.length);
      (localService.data as any).oldPasswords = oldPasswords;

      // Consume the token together with its expiration date; the token is checked again under the row lock,
      // so it can be used at most once even for concurrent requests.
      delete (localService.data as any).resetPasswordToken;
      delete (localService.data as any).resetPasswordTokenHash;
      delete (localService.data as any).resetPasswordTokenExpireAt;

      const changed = await this.service('auth').updateLocalPassword(localService.userId, localService.data as any, { resetToken: token });
      if (!changed) {
        res.status(400).send({ error: 'invalid-token', message: 'Invalid token.' });
        return;
      }
      this.log.save('password-reset-success', { email, userId: localService.userId }, 'info');

      res.status(200).send({ success: true });
    } catch (error: any) {
      this.log.save('password-reset-error', { email, error: error.message, stack: error.stack }, 'error');
      res.status(500).send({ error: 'internal-server-error', message: 'Internal server error.' });
    }
  }
}
