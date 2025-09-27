import { BadRequestException, ConflictException, InternalServerErrorException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ServiceAccountsService } from './service-accounts.service';
import { ServiceAccount } from './service-account.types';
import { ServiceAccountsRepository } from './service-accounts.repository';
import { CloudflareKvError } from '../cloudflare/cloudflare-kv.client';
import type { CloudflareKvClient } from '../cloudflare/cloudflare-kv.client';

class InMemoryKvClient {
  private readonly store = new Map<string, string>();

  async getValue(key: string): Promise<string | undefined> {
    return this.store.get(key);
  }

  async putValue(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async deleteValue(key: string): Promise<void> {
    this.store.delete(key);
  }

  peek(key: string): string | undefined {
    return this.store.get(key);
  }
}

describe('ServiceAccountsService', () => {
  const originalKey = process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY;
  const encryptionKey = Buffer.alloc(32, 7).toString('base64');

  const createService = () => {
    const kv = new InMemoryKvClient();
    const repository = new ServiceAccountsRepository(kv as unknown as CloudflareKvClient);
    const service = new ServiceAccountsService(repository);
    return { service, kv, repository };
  };

  beforeEach(() => {
    process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY = encryptionKey;
  });

  afterAll(() => {
    if (originalKey) {
      process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY = originalKey;
    } else {
      delete process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY;
    }
  });

  it('creates and retrieves encrypted service accounts', async () => {
    const { service, kv } = createService();

    const account = await service.createAccount({
      accountId: 'billing-service',
      displayName: 'Billing',
      apiKey: 'super-secret',
      defaultSesAccountId: 'primary',
      sesAccounts: [
        {
          id: 'primary',
          region: 'us-east-1',
          accessKeyId: 'AKIA123',
          secretAccessKey: 'secret',
          configurationSetName: 'main-set',
        },
      ],
      mail: {
        defaultFrom: 'billing@example.com',
        replyTo: ['support@example.com'],
      },
    });

    expect(account.id).toBe('billing-service');
    expect(account.defaultSesAccountId).toBe('primary');
    expect(account.mail.defaultFrom).toBe('billing@example.com');

    const stored = kv.peek('service-account:billing-service');
    expect(stored).toBeDefined();
    const parsed = JSON.parse(stored ?? '{}');
    expect(parsed.apiKeyHash).toBe(createHash('sha256').update('super-secret').digest('hex'));
    expect(typeof parsed.encryptedPayload).toBe('string');

    const reloaded = await service.findByApiKey('super-secret');
    expect(reloaded).toBeDefined();
    expect((reloaded as ServiceAccount).sesAccounts[0].accessKeyId).toBe('AKIA123');
  });

  it('rejects duplicate SES account identifiers', async () => {
    const { service } = createService();

    await expect(
      service.createAccount({
        accountId: 'duplicate-test',
        apiKey: 'key',
        defaultSesAccountId: 'primary',
        sesAccounts: [
          {
            id: 'primary',
            region: 'us-east-1',
            accessKeyId: 'AKIA1',
            secretAccessKey: 'secret',
          },
          {
            id: 'primary',
            region: 'us-east-2',
            accessKeyId: 'AKIA2',
            secretAccessKey: 'secret-2',
          },
        ],
        mail: {},
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents creating a service account with an existing id', async () => {
    const { service } = createService();

    await service.createAccount({
      accountId: 'duplicate-id',
      apiKey: 'first-key',
      defaultSesAccountId: 'primary',
      sesAccounts: [
        {
          id: 'primary',
          region: 'us-east-1',
          accessKeyId: 'AKIA1',
          secretAccessKey: 'secret',
        },
      ],
      mail: {},
    });

    await expect(
      service.createAccount({
        accountId: 'duplicate-id',
        apiKey: 'second-key',
        defaultSesAccountId: 'primary',
        sesAccounts: [
          {
            id: 'primary',
            region: 'us-east-1',
            accessKeyId: 'AKIA1',
            secretAccessKey: 'secret',
          },
        ],
        mail: {},
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents creating a service account with an existing api key hash', async () => {
    const { service } = createService();

    await service.createAccount({
      accountId: 'first-account',
      apiKey: 'shared-key',
      defaultSesAccountId: 'primary',
      sesAccounts: [
        {
          id: 'primary',
          region: 'us-east-1',
          accessKeyId: 'AKIA1',
          secretAccessKey: 'secret',
        },
      ],
      mail: {},
    });

    await expect(
      service.createAccount({
        accountId: 'second-account',
        apiKey: 'shared-key',
        defaultSesAccountId: 'primary',
        sesAccounts: [
          {
            id: 'primary',
            region: 'us-east-1',
            accessKeyId: 'AKIA2',
            secretAccessKey: 'secret-2',
          },
        ],
        mail: {},
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('wraps Cloudflare KV failures in an internal server error', async () => {
    const failingRepository = new ServiceAccountsRepository({
      async getValue() {
        return undefined;
      },
      async putValue() {
        throw new CloudflareKvError('boom');
      },
      async deleteValue() {
        return undefined;
      },
    } as unknown as CloudflareKvClient);

    const service = new ServiceAccountsService(failingRepository);

    await expect(
      service.createAccount({
        accountId: 'kv-failure',
        apiKey: 'key',
        defaultSesAccountId: 'primary',
        sesAccounts: [
          {
            id: 'primary',
            region: 'us-east-1',
            accessKeyId: 'AKIA1',
            secretAccessKey: 'secret',
          },
        ],
        mail: {},
      }),
    ).rejects.toThrow(InternalServerErrorException);
  });
});
