import { Test, TestingModule } from '@nestjs/testing';
import { MailController } from './mail.controller';
import { MailService } from './mail.service';
import { SendEmailRequestDto } from './dto/send-email-request.dto';
import { ServiceAccount } from '../service-accounts/service-account.types';
import { ApiKeyGuard } from '../auth/api-key.guard';
import { ServiceAccountsService } from '../service-accounts/service-accounts.service';

describe('MailController', () => {
  let controller: MailController;
  let mailService: MailService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MailController],
      providers: [
        {
          provide: MailService,
          useValue: {
            sendEmails: jest.fn(),
          },
        },
        {
          provide: ApiKeyGuard,
          useValue: { canActivate: () => true },
        },
        {
          provide: ServiceAccountsService,
          useValue: { findByApiKey: jest.fn() },
        },
      ],
    }).compile();

    controller = module.get<MailController>(MailController);
    mailService = module.get<MailService>(MailService);
  });

  it('should delegate to the mail service and return its response', async () => {
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['user@example.com'],
          content: {
            subject: 'Subject',
            text: 'Hello Tester',
          },
          variables: { userName: 'Tester' },
        },
      ],
    };
    const account: ServiceAccount = {
      id: 'sample-account',
      displayName: 'Sample',
      defaultSesAccountId: 'primary',
      sesAccounts: [
        {
          id: 'primary',
          region: 'us-east-1',
          accessKeyId: 'AKIAxxx',
          secretAccessKey: 'secret',
        },
      ],
      mail: {
        defaultFrom: 'noreply@example.com',
      },
    };

    const expected = [{ messageId: 'abc-123', sesAccountId: 'primary' }];
    jest.spyOn(mailService, 'sendEmails').mockResolvedValue(expected);

    const response = await controller.sendEmail(payload, account);

    expect(mailService.sendEmails).toHaveBeenCalledWith(account, payload);
    expect(response).toEqual({
      results: [
        {
          index: 0,
          messageId: 'abc-123',
          sesAccountId: 'primary',
        },
      ],
    });
  });
});
