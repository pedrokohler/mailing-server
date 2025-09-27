import { Injectable, Logger } from '@nestjs/common';
import { CloudflareKvClient, CloudflareKvError } from '../cloudflare/cloudflare-kv.client';

export interface ServiceAccountRecord {
  accountId: string;
  displayName?: string;
  apiKeyHash: string;
  encryptedPayload: string;
}

@Injectable()
export class ServiceAccountsRepository {
  private readonly logger = new Logger(ServiceAccountsRepository.name);
  private readonly accountKeyPrefix = 'service-account:';
  private readonly apiKeyHashPrefix = 'service-account:api-key:';

  constructor(private readonly kv: CloudflareKvClient) {}

  async create(record: ServiceAccountRecord): Promise<void> {
    const accountKey = this.buildAccountKey(record.accountId);
    const apiKeyKey = this.buildApiKeyKey(record.apiKeyHash);
    const payload = JSON.stringify(record);

    await this.kv.putValue(accountKey, payload);
    try {
      await this.kv.putValue(apiKeyKey, record.accountId);
    } catch (error: unknown) {
      this.logger.error(`Rolling back service account ${record.accountId} after index failure`, error as Error);
      await this.kv.deleteValue(accountKey);
      throw error;
    }
  }

  async findByAccountId(accountId: string): Promise<ServiceAccountRecord | undefined> {
    const raw = await this.kv.getValue(this.buildAccountKey(accountId));
    if (!raw) {
      return undefined;
    }
    return this.safeParse(raw);
  }

  async findAccountIdByApiKeyHash(hash: string): Promise<string | undefined> {
    return this.kv.getValue(this.buildApiKeyKey(hash));
  }

  private safeParse(raw: string): ServiceAccountRecord | undefined {
    try {
      const parsed = JSON.parse(raw) as ServiceAccountRecord;
      if (!parsed?.accountId || !parsed?.apiKeyHash || !parsed?.encryptedPayload) {
        throw new Error('Incomplete service account record');
      }
      return parsed;
    } catch (error: unknown) {
      this.logger.error('Failed to parse service account record from Cloudflare KV', error as Error);
      throw new CloudflareKvError('Corrupted service account record in Cloudflare KV', undefined, error);
    }
  }

  private buildAccountKey(accountId: string): string {
    return `${this.accountKeyPrefix}${accountId}`;
  }

  private buildApiKeyKey(hash: string): string {
    return `${this.apiKeyHashPrefix}${hash}`;
  }
}
