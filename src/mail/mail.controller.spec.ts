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
            sendEmail: jest.fn(),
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
      to: ['user@example.com'],
      variables: { userName: 'Tester' },
    };
    const account: ServiceAccount = {
      id: 'sample-account',
      apiKey: 'secret',
      displayName: 'Sample',
      ses: {
        region: 'us-east-1',
        accessKeyId: 'AKIAxxx',
        secretAccessKey: 'secret',
      },
      mail: {
        from: 'noreply@example.com',
        template: {
          subject: 'Subject',
          html: '<p>Hello</p>',
        },
      },
    };

    const expected = { messageId: 'abc-123' };
    jest.spyOn(mailService, 'sendEmail').mockResolvedValue(expected);

    const response = await controller.sendEmail(payload, account);

    expect(mailService.sendEmail).toHaveBeenCalledWith(account, payload);
    expect(response).toEqual(expected);
  });
});
