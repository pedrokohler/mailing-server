import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';

@Injectable()
export class RegistrationTokenGuard implements CanActivate {
  private readonly headerName = 'x-admin-token';

  canActivate(context: ExecutionContext): boolean {
    const token = process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN;
    if (!token) {
      throw new UnauthorizedException('Service account registration is disabled');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.header(this.headerName);

    if (!provided || provided !== token) {
      throw new UnauthorizedException('Invalid registration token');
    }

    return true;
  }
}
