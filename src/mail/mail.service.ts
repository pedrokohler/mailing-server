import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { SendEmailRequestDto } from './dto/send-email-request.dto';
import { buildTemplateContext, renderTemplate } from './template.renderer';
import { ServiceAccount } from '../service-accounts/service-account.types';

interface SendEmailResult {
  messageId: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly clientsByAccountId = new Map<string, SESv2Client>();

  async sendEmail(account: ServiceAccount, payload: SendEmailRequestDto): Promise<SendEmailResult> {
    const destination = this.resolveDestination(account, payload);
    const replyTo = this.resolveReplyTo(account, payload);
    const context = buildTemplateContext(account, payload);

    const subject = renderTemplate(account.mail.template.subject, context);
    const htmlBody = renderTemplate(account.mail.template.html, context);
    const textBody = renderTemplate(account.mail.template.text, context);

    if (!subject) {
      throw new BadRequestException('Rendered subject is empty');
    }

    if (!htmlBody && !textBody) {
      throw new BadRequestException('Rendered template does not contain any body content');
    }

    const charset = account.mail.template.charset ?? account.ses.defaultCharset ?? 'UTF-8';

    const command = new SendEmailCommand({
      FromEmailAddress: account.mail.from,
      Destination: {
        ToAddresses: destination.to,
        CcAddresses: destination.cc,
        BccAddresses: destination.bcc,
      },
      ReplyToAddresses: replyTo.length ? replyTo : undefined,
      Content: {
        Simple: {
          Subject: {
            Data: subject,
            Charset: charset,
          },
          Body: {
            Html: htmlBody
              ? {
                  Data: htmlBody,
                  Charset: charset,
                }
              : undefined,
            Text: textBody
              ? {
                  Data: textBody,
                  Charset: charset,
                }
              : undefined,
          },
        },
      },
      ConfigurationSetName: account.ses.configurationSetName,
    });

    const client = this.getClient(account);
    const response = await client.send(command);

    if (!response.MessageId) {
      throw new Error('SES SendEmailCommand did not return a MessageId');
    }

    this.logger.log(`Email sent via account ${account.id} (messageId=${response.MessageId})`);

    return { messageId: response.MessageId };
  }

  private resolveDestination(account: ServiceAccount, payload: SendEmailRequestDto) {
    const to = payload.to?.length ? payload.to : account.mail.defaultTo;
    if (!to || !to.length) {
      throw new BadRequestException('No recipients provided, and no defaultTo configured for this account');
    }

    return {
      to,
      cc: this.pickNonEmpty(payload.cc ?? account.mail.defaultCc),
      bcc: this.pickNonEmpty(payload.bcc ?? account.mail.defaultBcc),
    };
  }

  private resolveReplyTo(account: ServiceAccount, payload: SendEmailRequestDto): string[] {
    return this.pickNonEmpty(payload.replyTo ?? account.mail.replyTo);
  }

  private pickNonEmpty(list?: string[]): string[] {
    if (!list || !Array.isArray(list)) {
      return [];
    }
    return list.filter(Boolean);
  }

  private getClient(account: ServiceAccount): SESv2Client {
    const cached = this.clientsByAccountId.get(account.id);
    if (cached) {
      return cached;
    }

    const client = new SESv2Client({
      region: account.ses.region,
      credentials: {
        accessKeyId: account.ses.accessKeyId,
        secretAccessKey: account.ses.secretAccessKey,
      },
    });

    this.clientsByAccountId.set(account.id, client);
    return client;
  }
}
