import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MailController } from './mail/mail.controller';
import { MailService } from './mail/mail.service';
import { ApiKeyGuard } from './auth/api-key.guard';
import { ServiceAccountsModule } from './service-accounts/service-accounts.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), ServiceAccountsModule],
  controllers: [MailController],
  providers: [MailService, ApiKeyGuard],
})
export class AppModule {}
