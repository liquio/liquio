import crypto from 'node:crypto';

import { Log } from '@liquio/back-core';

import { BaseModel, DataTypes, Sequelize } from './base_model';
import { loadConfig } from '../config';

export interface ClientAttributes {
  clientId: string;
  secret?: string | null;
  need_secret: boolean;
  requirements?: string[];
  redirectUri: string[];
  grants?: string[];
  scope?: string[];
  client_name: string;
  need_scope_approve: boolean;
}

function secretsEqual(stored: unknown, candidate: unknown): boolean {
  if (typeof stored !== 'string' || !stored || typeof candidate !== 'string' || !candidate) return false;

  const storedBuffer = Buffer.from(stored);
  const candidateBuffer = Buffer.from(candidate);

  return storedBuffer.length === candidateBuffer.length && crypto.timingSafeEqual(storedBuffer, candidateBuffer);
}

/**
 * A Client model for the OAuth clients: services that connect via OAuth2 protocol.
 */
export class ClientModel extends BaseModel<ClientAttributes> {
  private static isVerified = false;

  constructor(sequelize: Sequelize) {
    super(sequelize);

    this.entity = this.sequelize.define(
      'clients',
      {
        clientId: {
          type: DataTypes.STRING,
          allowNull: false,
          primaryKey: true,
        },
        secret: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        need_secret: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        requirements: {
          type: DataTypes.ARRAY(DataTypes.STRING),
          allowNull: true,
        },
        redirectUri: {
          type: DataTypes.ARRAY(DataTypes.STRING),
          allowNull: false,
        },
        grants: {
          type: DataTypes.ARRAY(DataTypes.STRING),
          allowNull: true,
          defaultValue: ['authorization_code'],
        },
        scope: {
          type: DataTypes.ARRAY(DataTypes.STRING),
          allowNull: false,
          defaultValue: [],
        },
        client_name: {
          type: DataTypes.STRING,
          allowNull: false,
          defaultValue: 'Unnamed client',
        },
        need_scope_approve: {
          type: DataTypes.BOOLEAN,
          defaultValue: true,
        },
      },
      {
        timestamps: false,
        tableName: 'clients',
      },
    );
  }

  async init() {
    if (!ClientModel.isVerified) {
      ClientModel.isVerified = true;

      const authConf = loadConfig().oauth;
      const clientId = authConf?.defaults?.client_id;
      const clientName = authConf?.defaults?.client_name ?? 'client';
      const redirectUri = authConf?.defaults?.redirect_uri || [];
      const scope = authConf?.defaults?.scope;

      if (!clientId) {
        throw new Error('Default client ID is not defined');
      }

      const log = Log.getInstance();
      const portalSecret = authConf?.defaults?.client_secret;
      const portalSecretState =
        !portalSecret || typeof portalSecret !== 'string'
          ? 'secret-not-configured'
          : (authConf?.secret_key ?? []).includes(portalSecret)
            ? 'secret-is-service-key'
            : 'valid';
      const valid = portalSecretState === 'valid';
      const explicit = typeof authConf?.defaults?.need_secret === 'boolean';
      const desired = authConf?.defaults?.need_secret ?? true;

      const [found, created] = await this.entity.findOrCreate({
        where: { clientId },
        logging: false,
        defaults: {
          clientId,
          client_name: clientName,
          // Follows the configured default (false unless a deployment enables scope approval).
          need_scope_approve: authConf?.defaults?.need_scope_approve ?? false,
          secret: valid ? portalSecret : null,
          redirectUri,
          grants: ['authorization_code'],
          need_secret: desired && valid,
          scope,
        },
      });

      if (created) {
        if (desired && !valid) {
          log.save('default-client-not-made-confidential', { clientId, reason: portalSecretState }, 'error');
        }
        return;
      }

      const row: any = (found as any)?.dataValues ?? found;
      const notConfidentialReason = valid ? 'secret-mismatch' : portalSecretState;

      // Public row: keep its secret in sync with the dedicated portal secret.
      if (row.need_secret !== true && valid && !secretsEqual(row.secret, portalSecret)) {
        await this.entity.update({ secret: portalSecret }, { where: { clientId }, logging: false });
        row.secret = portalSecret;
        log.save('default-client-secret-updated', { clientId }, 'info');
      }

      if (explicit && desired && row.need_secret !== true) {
        if (valid && secretsEqual(row.secret, portalSecret)) {
          await this.entity.update({ need_secret: true }, { where: { clientId }, logging: false });
          row.need_secret = true;
          log.save('default-client-need-secret-updated', { clientId, needSecret: true }, 'warning');
        } else {
          log.save('default-client-not-made-confidential', { clientId, reason: notConfidentialReason }, 'error');
        }
      } else if (explicit && !desired && row.need_secret === true) {
        await this.entity.update({ need_secret: false }, { where: { clientId }, logging: false });
        row.need_secret = false;
        log.save('default-client-need-secret-updated', { clientId, needSecret: false }, 'info');
      }

      if (row.need_secret === true && (!valid || !secretsEqual(row.secret, portalSecret))) {
        log.save('default-client-secret-mismatch', { clientId, reason: notConfidentialReason }, 'error');
      }
    }
  }
}
