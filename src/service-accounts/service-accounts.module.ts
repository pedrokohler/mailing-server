import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ServiceAccountEntity, ServiceAccountSchema } from './service-account.schema';
import { ServiceAccountsService } from './service-accounts.service';
import { ServiceAccountsController } from './service-accounts.controller';
import { RegistrationTokenGuard } from './guards/registration-token.guard';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: ServiceAccountEntity.name,
        schema: ServiceAccountSchema,
      },
    ]),
  ],
  controllers: [ServiceAccountsController],
  providers: [ServiceAccountsService, RegistrationTokenGuard],
  exports: [ServiceAccountsService],
})
export class ServiceAccountsModule {}
