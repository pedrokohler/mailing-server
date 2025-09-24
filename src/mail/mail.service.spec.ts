import { BadRequestException } from '@nestjs/common';
import { SendEmailCommand } from '@aws-sdk/client-sesv2';
import { MailService } from './mail.service';
import { ServiceAccount } from '../service-accounts/service-account.types';
import { SendEmailRequestDto } from './dto/send-email-request.dto';

describe('MailService', () => {
  const baseAccount: ServiceAccount = {
    id: 'test-account',
    displayName: 'Test Account',
    defaultSesAccountId: 'primary',
    sesAccounts: [
      {
        id: 'primary',
        region: 'us-east-1',
        accessKeyId: 'AKIA123',
        secretAccessKey: 'secret',
        defaultCharset: 'UTF-8',
      },
      {
        id: 'eu',
        displayName: 'EU region',
        region: 'eu-west-1',
        accessKeyId: 'AKIA456',
        secretAccessKey: 'secret-2',
        configurationSetName: 'cs-eu',
      },
    ],
    mail: {
      defaultFrom: 'noreply@example.com',
      allowedFroms: ['noreply@example.com', 'alerts@example.com'],
      replyTo: ['support@example.com'],
      defaultTo: ['backup@example.com'],
    },
  };

  const createService = () => new MailService();

  it('renders a template for each message and uses account defaults', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['primary@example.com'],
          variables: { userName: 'Ada' },
          template: {
            subject: 'Welcome {{userName}}',
            html: '<p>Hello {{userName}}</p>',
            text: 'Hello {{userName}}',
          },
        },
      ],
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-123' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    const results = await service.sendEmails(baseAccount, payload);

    expect(results).toEqual([{ messageId: 'msg-123', sesAccountId: 'primary' }]);
    expect(sendMock).toHaveBeenCalledTimes(1);

    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    expect(command.input.Destination?.ToAddresses).toEqual(['primary@example.com']);
    expect(command.input.ReplyToAddresses).toEqual(['support@example.com']);
    expect(command.input.Content?.Simple?.Subject?.Data).toBe('Welcome Ada');
    expect(command.input.Content?.Simple?.Body?.Html?.Data).toBe('<p>Hello Ada</p>');
    expect(command.input.Content?.Simple?.Body?.Text?.Data).toBe('Hello Ada');
    expect(command.input.FromEmailAddress).toBe('noreply@example.com');
  });

  it('supports direct content and selecting a specific SES account', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          sesAccountId: 'eu',
          from: 'alerts@example.com',
          to: ['security@example.com'],
          content: {
            subject: 'Alert',
            text: 'Critical incident',
          },
        },
      ],
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-456' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    const results = await service.sendEmails(baseAccount, payload);

    expect(results).toEqual([{ messageId: 'msg-456', sesAccountId: 'eu' }]);
    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    expect(command.input.FromEmailAddress).toBe('alerts@example.com');
    expect(command.input.Destination?.ToAddresses).toEqual(['security@example.com']);
    expect(command.input.ConfigurationSetName).toBe('cs-eu');
    expect(command.input.Content?.Simple?.Body?.Text?.Charset).toBe('UTF-8');
  });

  it('uses account default recipients when a message omits them', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          content: {
            subject: 'No recipients provided',
            text: 'Fallback to defaults',
          },
        },
      ],
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-789' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    await service.sendEmails(baseAccount, payload);

    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    expect(command.input.Destination?.ToAddresses).toEqual(['backup@example.com']);
  });

  it('rejects senders outside the allowed list', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          from: 'unauthorised@example.com',
          to: ['user@example.com'],
          content: {
            subject: 'Hi',
            text: 'Hello',
          },
        },
      ],
    };

    await expect(service.sendEmails(baseAccount, payload)).rejects.toThrow(BadRequestException);
  });

  it('fails when payload has no messages', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [],
    };

    await expect(service.sendEmails(baseAccount, payload)).rejects.toThrow(BadRequestException);
  });
});
