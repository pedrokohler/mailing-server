import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Model } from 'mongoose';
import { ServiceAccountsService } from './service-accounts.service';
import { ServiceAccountDocument } from './service-account.schema';
import { ServiceAccount } from './service-account.types';

describe('ServiceAccountsService', () => {
  const originalKey = process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY;
  const encryptionKey = Buffer.alloc(32, 7).toString('base64');

  const savedDocuments: Array<Partial<ServiceAccountDocument>> = [];
  const createMock = jest
    .fn<Promise<Partial<ServiceAccountDocument>>, [unknown]>()
    .mockImplementation(async (doc: unknown) => {
      const record = doc as Partial<ServiceAccountDocument>;
      savedDocuments.push(record);
      return record;
    });

  const findOneMock = jest
    .fn()
    .mockImplementation((criteria: { apiKeyHash: string }) => ({
      lean: () => ({
        exec: async () =>
          savedDocuments.find(
            (doc) => doc.apiKeyHash === criteria.apiKeyHash,
          ) ?? null,
      }),
    }));

  const modelStub = {
    create: createMock,
    findOne: findOneMock,
  } as unknown as Model<ServiceAccountDocument>;

  const createService = () => new ServiceAccountsService(modelStub);

  beforeEach(() => {
    process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY = encryptionKey;
    savedDocuments.length = 0;
    createMock.mockClear();
    findOneMock.mockClear();
  });

  afterAll(() => {
    if (originalKey) {
      process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY = originalKey;
    } else {
      delete process.env.SERVICE_ACCOUNT_ENCRYPTION_KEY;
    }
  });

  it('creates and retrieves encrypted service accounts', async () => {
    const service = createService();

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
    expect(createMock).toHaveBeenCalledTimes(1);

    const saved = savedDocuments[0];
    expect(saved).toBeDefined();
    expect(saved.apiKeyHash).toBe(
      createHash('sha256').update('super-secret').digest('hex'),
    );
    expect(typeof saved.encryptedPayload).toBe('string');

    const reloaded = await service.findByApiKey('super-secret');
    expect(reloaded).toBeDefined();
    expect((reloaded as ServiceAccount).sesAccounts[0].accessKeyId).toBe(
      'AKIA123',
    );
  });

  it('rejects duplicate SES account identifiers', async () => {
    const service = createService();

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

  it('translates duplicate key errors into ConflictException', async () => {
    const duplicateModel = {
      create: jest.fn().mockRejectedValue({ code: 11000 }),
      findOne: findOneMock,
    } as unknown as Model<ServiceAccountDocument>;

    const service = new ServiceAccountsService(duplicateModel);

    await expect(
      service.createAccount({
        accountId: 'conflict',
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
    ).rejects.toThrow(ConflictException);
  });
});
