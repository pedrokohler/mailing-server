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

interface ResolvedAttachment {
  filename: string;
  contentType: string;
  contentDisposition: 'attachment' | 'inline';
  contentId?: string;
  data: Buffer;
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
      const attachments = this.resolveAttachments(account, message, index);

      const command = attachments.length
        ? this.buildRawEmailCommand({
            from,
            destination,
            replyTo,
            content,
            attachments,
            sesAccount,
          })
        : this.buildSimpleEmailCommand({
            from,
            destination,
            replyTo,
            content,
            sesAccount,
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

  private resolveAttachments(
    account: ServiceAccount,
    message: SendEmailMessageDto,
    index: number,
  ): ResolvedAttachment[] {
    if (!message.attachments?.length) {
      return [];
    }

    const context = buildTemplateContext(account, message);

    return message.attachments.map((attachment, attachmentIndex) => {
      const filename = renderTemplate(attachment.filename, context)?.trim();
      if (!filename) {
        throw new BadRequestException(
          `Attachment at index ${attachmentIndex} in message ${index} must specify a filename`,
        );
      }

      const rawContent = attachment.content?.replace(/\s+/g, '') ?? '';
      if (!rawContent) {
        throw new BadRequestException(
          `Attachment ${filename} in message ${index} must provide Base64 content`,
        );
      }

      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(rawContent)) {
        throw new BadRequestException(
          `Attachment ${filename} in message ${index} does not contain valid Base64 content`,
        );
      }

      const data = Buffer.from(rawContent, 'base64');
      if (!data.length) {
        throw new BadRequestException(
          `Attachment ${filename} in message ${index} decoded to an empty payload`,
        );
      }

      const contentType = renderTemplate(attachment.contentType, context)?.trim() || 'application/octet-stream';
      const contentDisposition = (attachment.contentDisposition ?? 'attachment') as 'attachment' | 'inline';
      const contentId = renderTemplate(attachment.contentId, context)?.trim();

      return {
        filename,
        contentType,
        contentDisposition,
        contentId: contentId || undefined,
        data,
      };
    });
  }

  private buildSimpleEmailCommand(params: {
    from: string;
    destination: { to: string[]; cc: string[]; bcc: string[] };
    replyTo: string[];
    content: ResolvedContent;
    sesAccount: ServiceAccountSesAccountConfig;
  }): SendEmailCommand {
    const { from, destination, replyTo, content, sesAccount } = params;

    return new SendEmailCommand({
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
  }

  private buildRawEmailCommand(params: {
    from: string;
    destination: { to: string[]; cc: string[]; bcc: string[] };
    replyTo: string[];
    content: ResolvedContent;
    attachments: ResolvedAttachment[];
    sesAccount: ServiceAccountSesAccountConfig;
  }): SendEmailCommand {
    const { from, destination, replyTo, content, attachments, sesAccount } = params;

    const message = this.composeMimeMessage({ from, destination, replyTo, content, attachments });

    return new SendEmailCommand({
      FromEmailAddress: from,
      Destination: {
        ToAddresses: destination.to,
        CcAddresses: destination.cc,
        BccAddresses: destination.bcc,
      },
      ReplyToAddresses: replyTo.length ? replyTo : undefined,
      Content: {
        Raw: {
          Data: message,
        },
      },
      ConfigurationSetName: sesAccount.configurationSetName,
    });
  }

  private composeMimeMessage(params: {
    from: string;
    destination: { to: string[]; cc: string[]; bcc: string[] };
    replyTo: string[];
    content: ResolvedContent;
    attachments: ResolvedAttachment[];
  }): Uint8Array {
    const { from, destination, replyTo, content, attachments } = params;

    const mixedBoundary = this.generateBoundary('mixed');
    const alternativeBoundary = this.generateBoundary('alt');

    const lines: string[] = [];
    lines.push(`From: ${from}`);
    if (destination.to.length) {
      lines.push(`To: ${destination.to.join(', ')}`);
    }
    if (destination.cc.length) {
      lines.push(`Cc: ${destination.cc.join(', ')}`);
    }
    if (replyTo.length) {
      lines.push(`Reply-To: ${replyTo.join(', ')}`);
    }
    lines.push(`Subject: ${this.encodeHeaderValue(content.subject, content.charset)}`);
    lines.push(`MIME-Version: 1.0`);
    lines.push(`Date: ${new Date().toUTCString()}`);

    lines.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`);
    lines.push('');

    const textBody = content.text;
    const htmlBody = content.html;
    if (textBody || htmlBody) {
      lines.push(`--${mixedBoundary}`);

      if (textBody && htmlBody) {
        lines.push(`Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`);
        lines.push('');
        lines.push(`--${alternativeBoundary}`);
        lines.push(
          `Content-Type: text/plain; charset=${content.charset}`,
        );
        lines.push('Content-Transfer-Encoding: base64');
        lines.push('');
        lines.push(...this.chunkBase64String(Buffer.from(textBody, this.mapCharsetToEncoding(content.charset)).toString('base64')));
        lines.push(`--${alternativeBoundary}`);
        lines.push(`Content-Type: text/html; charset=${content.charset}`);
        lines.push('Content-Transfer-Encoding: base64');
        lines.push('');
        lines.push(...this.chunkBase64String(Buffer.from(htmlBody, this.mapCharsetToEncoding(content.charset)).toString('base64')));
        lines.push(`--${alternativeBoundary}--`);
      } else if (textBody) {
        lines.push(`Content-Type: text/plain; charset=${content.charset}`);
        lines.push('Content-Transfer-Encoding: base64');
        lines.push('');
        lines.push(...this.chunkBase64String(Buffer.from(textBody, this.mapCharsetToEncoding(content.charset)).toString('base64')));
      } else if (htmlBody) {
        lines.push(`Content-Type: text/html; charset=${content.charset}`);
        lines.push('Content-Transfer-Encoding: base64');
        lines.push('');
        lines.push(...this.chunkBase64String(Buffer.from(htmlBody, this.mapCharsetToEncoding(content.charset)).toString('base64')));
      }
    }

    for (const attachment of attachments) {
      lines.push(`--${mixedBoundary}`);
      lines.push(`Content-Type: ${attachment.contentType}; name="${this.escapeHeaderParameter(attachment.filename)}"`);
      lines.push(
        `Content-Disposition: ${attachment.contentDisposition}; filename="${this.escapeHeaderParameter(attachment.filename)}"`,
      );
      if (attachment.contentId) {
        lines.push(`Content-ID: <${attachment.contentId}>`);
      }
      lines.push('Content-Transfer-Encoding: base64');
      lines.push('');
      lines.push(...this.chunkBase64String(attachment.data.toString('base64')));
    }

    lines.push(`--${mixedBoundary}--`);
    lines.push('');

    return Buffer.from(lines.join('\r\n'));
  }

  private generateBoundary(prefix: string): string {
    return `${prefix}_${Math.random().toString(16).slice(2, 10)}`;
  }

  private chunkBase64String(data: string, lineLength = 76): string[] {
    const chunks: string[] = [];
    for (let index = 0; index < data.length; index += lineLength) {
      chunks.push(data.slice(index, index + lineLength));
    }
    if (chunks.length === 0) {
      chunks.push('');
    }
    return chunks;
  }

  private mapCharsetToEncoding(charset: string): BufferEncoding {
    const normalized = charset.trim().toLowerCase();
    switch (normalized) {
      case 'utf-8':
      case 'utf8':
        return 'utf8';
      case 'us-ascii':
      case 'ascii':
        return 'ascii';
      case 'iso-8859-1':
      case 'latin1':
        return 'latin1';
      default:
        return 'utf8';
    }
  }

  private encodeHeaderValue(value: string, charset: string): string {
    const buffer = Buffer.from(value, this.mapCharsetToEncoding(charset));
    return `=?${charset}?B?${buffer.toString('base64')}?=`;
  }

  private escapeHeaderParameter(value: string): string {
    return value.replace(/"/g, '\\"');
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
