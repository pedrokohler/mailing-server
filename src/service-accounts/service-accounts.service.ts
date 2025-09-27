import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ServiceAccountsRepository } from './service-accounts.repository';
import {
  ServiceAccount,
  ServiceAccountMailSettings,
  ServiceAccountPayload,
  ServiceAccountSesAccountConfig,
} from './service-account.types';
import { CloudflareKvError } from '../cloudflare/cloudflare-kv.client';

export interface CreateServiceAccountInput {
  accountId: string;
  displayName?: string;
  apiKey: string;
  defaultSesAccountId: string;
  sesAccounts: ServiceAccountSesAccountConfig[];
  mail: ServiceAccountMailSettings;
}

@Injectable()
export class ServiceAccountsService {
  private readonly logger = new Logger(ServiceAccountsService.name);
  private readonly encryptionKey: Buffer;

  constructor(private readonly repository: ServiceAccountsRepository) {
    this.encryptionKey = this.resolveEncryptionKey();
  }

  async findByApiKey(apiKey: string): Promise<ServiceAccount | undefined> {
    const hash = this.hashApiKey(apiKey);
    const accountId = await this.repository.findAccountIdByApiKeyHash(hash);
    if (!accountId) {
      return undefined;
    }

    const record = await this.repository.findByAccountId(accountId);
    if (!record) {
      this.logger.error(`Service account index for hash ${hash} does not resolve to an entity`);
      return undefined;
    }

    const payload = this.decryptPayload(record.encryptedPayload);

    return {
      id: record.accountId,
      displayName: record.displayName ?? undefined,
      ...payload,
    };
  }

  async createAccount(input: CreateServiceAccountInput): Promise<ServiceAccount> {
    this.validateCreationInput(input);

    const payload: ServiceAccountPayload = {
      defaultSesAccountId: input.defaultSesAccountId,
      sesAccounts: input.sesAccounts.map((account) => ({ ...account })),
      mail: this.normaliseMailSettings(input.mail),
    };

    const encryptedPayload = this.encryptPayload(payload);
    const apiKeyHash = this.hashApiKey(input.apiKey);

    const existingAccount = await this.repository.findByAccountId(input.accountId);
    if (existingAccount) {
      throw new ConflictException('A service account with the same id already exists');
    }

    const existingWithApiKey = await this.repository.findAccountIdByApiKeyHash(apiKeyHash);
    if (existingWithApiKey) {
      throw new ConflictException('A service account with the same API key already exists');
    }

    try {
      await this.repository.create({
        accountId: input.accountId,
        displayName: input.displayName,
        apiKeyHash,
        encryptedPayload,
      });
    } catch (error: unknown) {
      if (error instanceof CloudflareKvError) {
        throw new InternalServerErrorException('Failed to persist service account to Cloudflare KV');
      }
      throw error;
    }

    this.logger.log(`Created service account ${input.accountId}`);

    return {
      id: input.accountId,
      displayName: input.displayName ?? undefined,
      ...payload,
    };
  }

  private encryptPayload(payload: ServiceAccountPayload): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const json = JSON.stringify(payload);
    const ciphertext = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return Buffer.concat([iv, authTag, ciphertext]).toString('base64');
  }

  private decryptPayload(serialized: string): ServiceAccountPayload {
    try {
      const buffer = Buffer.from(serialized, 'base64');
      if (buffer.length < 28) {
        throw new Error('Ciphertext too short');
      }

      const iv = buffer.subarray(0, 12);
      const authTag = buffer.subarray(12, 28);
      const encrypted = buffer.subarray(28);

      const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
      const parsed = JSON.parse(decrypted.toString('utf8')) as ServiceAccountPayload;
      this.validateStoredPayload(parsed);
      return parsed;
    } catch (error) {
      this.logger.error('Failed to decrypt service account payload', error as Error);
      throw new InternalServerErrorException('Failed to load service account configuration');
    }
  }

  private validateStoredPayload(payload: ServiceAccountPayload): void {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Payload is not an object');
    }

    if (!payload.defaultSesAccountId || typeof payload.defaultSesAccountId !== 'string') {
      throw new Error('Missing default SES account id');
    }

    if (!Array.isArray(payload.sesAccounts) || !payload.sesAccounts.length) {
      throw new Error('At least one SES account must be stored');
    }

    const ids = new Set<string>();
    for (const account of payload.sesAccounts) {
      if (!account.id) {
        throw new Error('Stored SES account is missing id');
      }
      ids.add(account.id);
    }

    if (!ids.has(payload.defaultSesAccountId)) {
      throw new Error('Stored payload default SES account id is not part of the SES accounts list');
    }
  }

  private validateCreationInput(input: CreateServiceAccountInput): void {
    if (!input.accountId) {
      throw new BadRequestException('accountId is required');
    }

    if (!input.apiKey) {
      throw new BadRequestException('apiKey is required');
    }

    if (!input.defaultSesAccountId) {
      throw new BadRequestException('defaultSesAccountId is required');
    }

    if (!Array.isArray(input.sesAccounts) || input.sesAccounts.length === 0) {
      throw new BadRequestException('At least one SES account must be provided');
    }

    const ids = new Set<string>();
    for (const account of input.sesAccounts) {
      if (!account.id) {
        throw new BadRequestException('Each SES account must define an id');
      }
      if (ids.has(account.id)) {
        throw new BadRequestException(`Duplicate SES account id detected: ${account.id}`);
      }
      ids.add(account.id);

      const requiredStrings: Array<[keyof ServiceAccountSesAccountConfig, string]> = [
        ['region', 'SES account region is required'],
        ['accessKeyId', 'SES account accessKeyId is required'],
        ['secretAccessKey', 'SES account secretAccessKey is required'],
      ];

      for (const [key, message] of requiredStrings) {
        if (typeof account[key] !== 'string' || account[key].trim().length === 0) {
          throw new BadRequestException(message);
        }
      }
    }

    if (!ids.has(input.defaultSesAccountId)) {
      throw new BadRequestException('defaultSesAccountId must reference one of the provided SES accounts');
    }
  }

  private normaliseMailSettings(mail: ServiceAccountMailSettings): ServiceAccountMailSettings {
    if (!mail) {
      return {};
    }

    const clean = (list?: string[]): string[] | undefined => {
      if (!Array.isArray(list)) {
        return undefined;
      }
      const unique = Array.from(new Set(list.map((item) => item.trim()).filter(Boolean)));
      return unique.length ? unique : undefined;
    };

    return {
      defaultFrom: mail.defaultFrom?.trim() || undefined,
      allowedFroms: clean(mail.allowedFroms),
      replyTo: clean(mail.replyTo),
      defaultTo: clean(mail.defaultTo),
      defaultCc: clean(mail.defaultCc),
      defaultBcc: clean(mail.defaultBcc),
    };
  }

  private hashApiKey(apiKey: string): string {
    return createHash('sha256').update(apiKey).digest('hex');
  }

  private resolveEncryptionKey(): Buffer {
    const raw = process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY;
    if (!raw) {
      throw new Error('Missing SERVICE_ACCOUNT_ENCRYPTION_KEY environment variable');
    }

    const candidates: Buffer[] = [];
    try {
      candidates.push(Buffer.from(raw, 'base64'));
    } catch (error) {
      this.logger.warn('Failed to parse encryption key as base64', error as Error);
    }

    if (/^[0-9a-fA-F]+$/.test(raw) && raw.length === 64) {
      candidates.push(Buffer.from(raw, 'hex'));
    }

    if (raw.length === 32) {
      candidates.push(Buffer.from(raw, 'utf8'));
    }

    for (const candidate of candidates) {
      if (candidate.length === 32) {
        return candidate;
      }
    }

    throw new Error('SERVICE_ACCOUNT_ENCRYPTION_KEY must decode to exactly 32 bytes (256 bits)');
  }
}
