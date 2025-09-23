import { createParamDecorator, ExecutionContext, InternalServerErrorException } from '@nestjs/common';
import { AuthenticatedRequest } from './api-key.guard';
import { ServiceAccount } from '../service-accounts/service-account.types';

export const ServiceAccountContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ServiceAccount => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.serviceAccount) {
      throw new InternalServerErrorException('Service account not found in request context');
    }
    return request.serviceAccount;
  },
);
