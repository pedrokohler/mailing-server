import { Module } from '@nestjs/common';
import { ServiceAccountsService } from './service-accounts.service';
import { ServiceAccountsController } from './service-accounts.controller';
import { RegistrationTokenGuard } from './guards/registration-token.guard';
import { CloudflareKvModule } from '../cloudflare/cloudflare-kv.module';
import { ServiceAccountsRepository } from './service-accounts.repository';

@Module({
  imports: [CloudflareKvModule],
  controllers: [ServiceAccountsController],
  providers: [ServiceAccountsService, ServiceAccountsRepository, RegistrationTokenGuard],
  exports: [ServiceAccountsService],
})
export class ServiceAccountsModule {}
