import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ServiceAccountsService } from './service-accounts.service';
import { CreateServiceAccountDto } from './dto/create-service-account.dto';
import { RegistrationTokenGuard } from './guards/registration-token.guard';

@Controller('service-accounts')
export class ServiceAccountsController {
  constructor(private readonly serviceAccountsService: ServiceAccountsService) {}

  @Post()
  @UseGuards(RegistrationTokenGuard)
  async create(@Body() dto: CreateServiceAccountDto) {
    const account = await this.serviceAccountsService.createAccount({
      accountId: dto.id,
      displayName: dto.displayName,
      apiKey: dto.apiKey,
      defaultSesAccountId: dto.defaultSesAccountId,
      sesAccounts: dto.sesAccounts.map((ses) => ({ ...ses })),
      mail: dto.mail ? { ...dto.mail } : {},
    });

    return {
      id: account.id,
      displayName: account.displayName,
      defaultSesAccountId: account.defaultSesAccountId,
      sesAccounts: account.sesAccounts.map((ses) => ({
        id: ses.id,
        displayName: ses.displayName,
        region: ses.region,
        configurationSetName: ses.configurationSetName,
        defaultCharset: ses.defaultCharset,
      })),
      mail: account.mail,
    };
  }
}
