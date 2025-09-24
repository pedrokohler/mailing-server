import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { SendEmailRequestDto } from './dto/send-email-request.dto';
import { MailService } from './mail.service';
import { ApiKeyGuard } from '../auth/api-key.guard';
import { ServiceAccountContext } from '../auth/service-account.decorator';
import { ServiceAccount } from '../service-accounts/service-account.types';

@Controller('emails')
@UseGuards(ApiKeyGuard)
export class MailController {
  constructor(private readonly mailService: MailService) {}

  @Post()
  async sendEmail(
    @Body() payload: SendEmailRequestDto,
    @ServiceAccountContext() account: ServiceAccount,
  ): Promise<{
    results: Array<{ index: number; messageId: string; sesAccountId: string }>;
  }> {
    const results = await this.mailService.sendEmails(account, payload);
    return {
      results: results.map((result, index) => ({
        index,
        messageId: result.messageId,
        sesAccountId: result.sesAccountId,
      })),
    };
  }
}
