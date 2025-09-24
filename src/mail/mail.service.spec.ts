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

  it('sends a raw message when attachments are included', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['recipient@example.com'],
          content: {
            subject: 'Report ready',
            html: '<p>See attachment</p>',
            text: 'See attachment',
          },
          attachments: [
            {
              filename: 'report.txt',
              contentType: 'text/plain',
              content: Buffer.from('example report', 'utf8').toString('base64'),
            },
          ],
        },
      ],
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-attachments' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    const results = await service.sendEmails(baseAccount, payload);

    expect(results).toEqual([{ messageId: 'msg-attachments', sesAccountId: 'primary' }]);

    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    expect(command.input.Content?.Raw?.Data).toBeDefined();
    expect(command.input.Content?.Simple).toBeUndefined();

    const raw = Buffer.from(command.input.Content?.Raw?.Data as Uint8Array).toString('utf8');
    expect(raw).toContain('Content-Disposition: attachment; filename="report.txt"');
    expect(raw).toContain('Content-Type: text/plain; name="report.txt"');
    expect(raw).toContain('Content-Type: text/plain; charset=UTF-8');
    expect(raw).toContain('U2VlIGF0dGFjaG1lbnQ=');
  });

  it('renders templated attachment metadata and inline disposition', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['recipient@example.com'],
          variables: {
            fileName: 'invoice.pdf',
            mime: 'application/pdf',
            cid: 'inline-invoice@example.com',
          },
          content: {
            subject: 'Résumé ready',
            html: '<p>Invoice attached</p>',
            text: 'Invoice attached',
          },
          attachments: [
            {
              filename: 'Invoice {{fileName}}',
              contentType: '{{mime}}',
              content: Buffer.from('inline payload', 'utf8').toString('base64'),
              contentDisposition: 'inline',
              contentId: '{{cid}}',
            },
          ],
        },
      ],
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-inline' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    await service.sendEmails(baseAccount, payload);

    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    const raw = Buffer.from(command.input.Content?.Raw?.Data as Uint8Array).toString('utf8');
    expect(raw).toContain('Subject: =?UTF-8?B?UsOpc3Vtw6kgcmVhZHk=?=');
    expect(raw).toContain('Content-Type: application/pdf; name="Invoice invoice.pdf"');
    expect(raw).toContain('Content-Disposition: inline; filename="Invoice invoice.pdf"');
    expect(raw).toContain('Content-ID: <inline-invoice@example.com>');
    expect(raw).toContain(Buffer.from('inline payload', 'utf8').toString('base64'));
  });

  it('defaults attachment metadata when optional fields are omitted', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['recipient@example.com'],
          content: {
            subject: 'Data dump',
            text: 'See payload',
          },
          attachments: [
            {
              filename: 'payload.bin',
              content: Buffer.from('payload-bytes', 'utf8').toString('base64'),
            },
          ],
        },
      ],
    };

    const sendMock = jest.fn().mockResolvedValue({ MessageId: 'msg-defaults' });
    jest
      .spyOn(service as unknown as { getClient: () => { send: typeof sendMock } }, 'getClient')
      .mockReturnValue({ send: sendMock });

    await service.sendEmails(baseAccount, payload);

    const command = sendMock.mock.calls[0][0] as SendEmailCommand;
    const raw = Buffer.from(command.input.Content?.Raw?.Data as Uint8Array).toString('utf8');
    expect(raw).toContain('Content-Type: application/octet-stream; name="payload.bin"');
    expect(raw).toContain('Content-Disposition: attachment; filename="payload.bin"');
  });

  it('rejects attachments with blank filenames', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['recipient@example.com'],
          content: {
            subject: 'Invalid',
            text: 'Invalid',
          },
          attachments: [
            {
              filename: '   ',
              content: Buffer.from('data', 'utf8').toString('base64'),
            },
          ],
        },
      ],
    };

    await expect(service.sendEmails(baseAccount, payload)).rejects.toThrow(
      'Attachment at index 0 in message 0 must specify a filename',
    );
  });

  it('rejects attachments with whitespace-only Base64 content', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['recipient@example.com'],
          content: {
            subject: 'Invalid',
            text: 'Invalid',
          },
          attachments: [
            {
              filename: 'report.txt',
              content: '  \n \t ',
            },
          ],
        },
      ],
    };

    await expect(service.sendEmails(baseAccount, payload)).rejects.toThrow(
      'Attachment report.txt in message 0 must provide Base64 content',
    );
  });

  it('rejects attachments with malformed Base64 payloads', async () => {
    const service = createService();
    const payload: SendEmailRequestDto = {
      messages: [
        {
          to: ['recipient@example.com'],
          content: {
            subject: 'Invalid',
            text: 'Invalid',
          },
          attachments: [
            {
              filename: 'report.txt',
              content: 'not-base64',
            },
          ],
        },
      ],
    };

    await expect(service.sendEmails(baseAccount, payload)).rejects.toThrow(
      'Attachment report.txt in message 0 does not contain valid Base64 content',
    );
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
