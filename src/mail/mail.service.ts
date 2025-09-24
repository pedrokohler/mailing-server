import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import {
  EmailBodyDto,
  SendEmailMessageDto,
  SendEmailRequestDto,
} from './dto/send-email-request.dto';
import { buildTemplateContext, renderTemplate } from './template.renderer';
import {
  ServiceAccount,
  ServiceAccountSesAccountConfig,
} from '../service-accounts/service-account.types';

interface SendEmailResult {
  messageId: string;
  sesAccountId: string;
}

interface ResolvedContent {
  subject: string;
  html?: string;
  text?: string;
  charset: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly clientsByAccountAndSes = new Map<string, SESv2Client>();

  async sendEmails(account: ServiceAccount, payload: SendEmailRequestDto): Promise<SendEmailResult[]> {
    if (!payload.messages || payload.messages.length === 0) {
      throw new BadRequestException('messages must contain at least one entry');
    }

    const results: SendEmailResult[] = [];
    for (const [index, message] of payload.messages.entries()) {
      const sesAccount = this.pickSesAccount(account, message.sesAccountId);
      const from = this.resolveFrom(account, message, index);
      const destination = this.resolveDestination(account, message, index);
      const replyTo = this.resolveReplyTo(account, message);
      const content = this.resolveContent(account, message, sesAccount, index);

      const command = new SendEmailCommand({
        FromEmailAddress: from,
        Destination: {
          ToAddresses: destination.to,
          CcAddresses: destination.cc,
          BccAddresses: destination.bcc,
        },
        ReplyToAddresses: replyTo.length ? replyTo : undefined,
        Content: {
          Simple: {
            Subject: {
              Data: content.subject,
              Charset: content.charset,
            },
            Body: {
              Html: content.html
                ? {
                    Data: content.html,
                    Charset: content.charset,
                  }
                : undefined,
              Text: content.text
                ? {
                    Data: content.text,
                    Charset: content.charset,
                  }
                : undefined,
            },
          },
        },
        ConfigurationSetName: sesAccount.configurationSetName,
      });

      const client = this.getClient(account.id, sesAccount);
      const response = await client.send(command);

      if (!response.MessageId) {
        throw new Error('SES SendEmailCommand did not return a MessageId');
      }

      this.logger.log(
        `Email sent via account ${account.id} (sesAccount=${sesAccount.id}, messageId=${response.MessageId})`,
      );

      results.push({
        messageId: response.MessageId,
        sesAccountId: sesAccount.id,
      });
    }

    return results;
  }

  private pickSesAccount(account: ServiceAccount, sesAccountId?: string): ServiceAccountSesAccountConfig {
    const targetId = sesAccountId ?? account.defaultSesAccountId;
    const match = account.sesAccounts.find((candidate) => candidate.id === targetId);
    if (!match) {
      throw new BadRequestException(`SES account ${targetId} is not available for service account ${account.id}`);
    }
    return match;
  }

  private resolveFrom(account: ServiceAccount, message: SendEmailMessageDto, index: number): string {
    const requested = message.from?.trim() || account.mail.defaultFrom?.trim();
    if (!requested) {
      throw new BadRequestException(`Message at index ${index} must specify a from address or have a default configured`);
    }

    if (account.mail.allowedFroms?.length) {
      const allowed = account.mail.allowedFroms.map((entry) => entry.trim());
      if (!allowed.includes(requested)) {
        throw new BadRequestException(
          `Sender ${requested} is not allowed for service account ${account.id}`,
        );
      }
    }

    return requested;
  }

  private resolveDestination(
    account: ServiceAccount,
    message: SendEmailMessageDto,
    index: number,
  ): { to: string[]; cc: string[]; bcc: string[] } {
    const to = this.pickNonEmpty(message.to ?? account.mail.defaultTo);
    if (!to.length) {
      throw new BadRequestException(
        `Message at index ${index} is missing recipients and no defaultTo is configured for the service account`,
      );
    }

    return {
      to,
      cc: this.pickNonEmpty(message.cc ?? account.mail.defaultCc),
      bcc: this.pickNonEmpty(message.bcc ?? account.mail.defaultBcc),
    };
  }

  private resolveReplyTo(account: ServiceAccount, message: SendEmailMessageDto): string[] {
    return this.pickNonEmpty(message.replyTo ?? account.mail.replyTo);
  }

  private resolveContent(
    account: ServiceAccount,
    message: SendEmailMessageDto,
    sesAccount: ServiceAccountSesAccountConfig,
    index: number,
  ): ResolvedContent {
    if (message.content) {
      return this.validateDirectContent(message.content, sesAccount, index);
    }

    if (message.template) {
      return this.renderTemplateContent(account, message, sesAccount, index);
    }

    throw new BadRequestException(`Message at index ${index} must provide either content or template`);
  }

  private validateDirectContent(
    content: EmailBodyDto,
    sesAccount: ServiceAccountSesAccountConfig,
    index: number,
  ): ResolvedContent {
    const subject = content.subject?.trim();
    if (!subject) {
      throw new BadRequestException(`Message at index ${index} has an empty subject`);
    }

    const html = content.html?.trim();
    const text = content.text?.trim();
    if (!html && !text) {
      throw new BadRequestException(
        `Message at index ${index} must include at least one of html or text content`,
      );
    }

    return {
      subject,
      html,
      text,
      charset: content.charset?.trim() || sesAccount.defaultCharset || 'UTF-8',
    };
  }

  private renderTemplateContent(
    account: ServiceAccount,
    message: SendEmailMessageDto,
    sesAccount: ServiceAccountSesAccountConfig,
    index: number,
  ): ResolvedContent {
    const template = message.template;
    if (!template?.subject) {
      throw new BadRequestException(`Message at index ${index} must define a template subject`);
    }

    const context = buildTemplateContext(account, message);
    const subject = renderTemplate(template.subject, context)?.trim();
    const html = renderTemplate(template.html, context)?.trim();
    const text = renderTemplate(template.text, context)?.trim();

    if (!subject) {
      throw new BadRequestException(`Rendered subject is empty for message at index ${index}`);
    }

    if (!html && !text) {
      throw new BadRequestException(
        `Rendered template produced an empty body for message at index ${index}`,
      );
    }

    return {
      subject,
      html,
      text,
      charset: template.charset?.trim() || sesAccount.defaultCharset || 'UTF-8',
    };
  }

  private pickNonEmpty(list?: string[]): string[] {
    if (!Array.isArray(list)) {
      return [];
    }

    return list.map((entry) => entry.trim()).filter(Boolean);
  }

  private getClient(accountId: string, sesAccount: ServiceAccountSesAccountConfig): SESv2Client {
    const key = `${accountId}:${sesAccount.id}`;
    const cached = this.clientsByAccountAndSes.get(key);
    if (cached) {
      return cached;
    }

    const client = new SESv2Client({
      region: sesAccount.region,
      credentials: {
        accessKeyId: sesAccount.accessKeyId,
        secretAccessKey: sesAccount.secretAccessKey,
      },
    });

    this.clientsByAccountAndSes.set(key, client);
    return client;
  }
}
