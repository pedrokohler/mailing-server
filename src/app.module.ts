import { Module } from '@nestjs/common';
import { MailController } from './mail/mail.controller';
import { MailService } from './mail/mail.service';
import { ServiceAccountsService } from './service-accounts/service-accounts.service';
import { ApiKeyGuard } from './auth/api-key.guard';

@Module({
  controllers: [MailController],
  providers: [MailService, ServiceAccountsService, ApiKeyGuard],
})
export class AppModule {}
