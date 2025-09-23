import { BadRequestException } from '@nestjs/common';
import { SendEmailCommand } from '@aws-sdk/client-sesv2';
import { MailService } from './mail.service';
import { ServiceAccount } from '../service-accounts/service-account.types';
import { SendEmailRequestDto } from './dto/send-email-request.dto';

describe('MailService', () => {
  const baseAccount: ServiceAccount = {
    id: 'test-account',
    apiKey: 'secret',
    displayName: 'Test Account',
    ses: {
      region: 'us-east-1',
      accessKeyId: 'AKIA123',
      secretAccessKey: 'secret',
    },
    mail: {
      from: 'noreply@example.com',
      template: {
        subject: 'Welcome {{userName}}',
        html: '<p>Hello {{userName}}</p>',
        text: 'Hello {{userName}}',
      },
      replyTo: ['support@example.com'],
      defaultTo: ['backup@example.com'],
    },
  };

  const createService = () => new MailService();

  it('sends a rendered email via SES', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      to: ['primary@example.com'],
      cc: ['cc@example.com'],
      variables: { userName: 'Ada' },
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-123' });

    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    const result = await service.sendEmail(baseAccount, payload);

    expect(result).toEqual({ messageId: 'msg-123' });
    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    expect(command).toBeInstanceOf(SendEmailCommand);
    expect(command.input.Destination?.ToAddresses).toEqual(['primary@example.com']);
    expect(command.input.Destination?.CcAddresses).toEqual(['cc@example.com']);
    expect(command.input.ReplyToAddresses).toEqual(['support@example.com']);
    expect(command.input.Content?.Simple?.Subject?.Data).toBe('Welcome Ada');
    expect(command.input.Content?.Simple?.Body?.Html?.Data).toBe('<p>Hello Ada</p>');
    expect(command.input.Content?.Simple?.Body?.Text?.Data).toBe('Hello Ada');
  });

  it('uses default recipients when request omits them', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      variables: { userName: 'Grace' },
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-456' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    await service.sendEmail(baseAccount, payload);

    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    expect(command.input.Destination?.ToAddresses).toEqual(['backup@example.com']);
  });

  it('throws when no recipients are configured', async () => {
    const service = createService();
    const account: ServiceAccount = {
      ...baseAccount,
      mail: {
        ...baseAccount.mail,
        defaultTo: undefined,
      },
    };

    const payload: SendEmailRequestDto = {
      variables: { userName: 'Test' },
    };

    await expect(service.sendEmail(account, payload)).rejects.toThrow(BadRequestException);
  });
});
