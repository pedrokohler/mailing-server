import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { ServiceAccountsService } from '../service-accounts/service-accounts.service';
import { ServiceAccount } from '../service-accounts/service-account.types';

export interface AuthenticatedRequest extends Request {
  serviceAccount?: ServiceAccount;
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly serviceAccounts: ServiceAccountsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const apiKeyHeader = request.header('x-api-key');

    if (!apiKeyHeader) {
      throw new UnauthorizedException('Missing x-api-key header');
    }

    const account = await this.serviceAccounts.findByApiKey(apiKeyHeader);
    if (!account) {
      throw new UnauthorizedException('Invalid API key');
    }

    request.serviceAccount = account;
    return true;
  }
}
