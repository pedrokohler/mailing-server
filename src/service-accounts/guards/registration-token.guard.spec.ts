import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { RegistrationTokenGuard } from './registration-token.guard';

const createContext = (
  headers: Record<string, string | undefined>,
): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        header: (name: string) => headers[name],
      }),
    }),
  }) as unknown as ExecutionContext;

describe('RegistrationTokenGuard', () => {
  const originalToken = process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN;

  afterAll(() => {
    if (originalToken) {
      process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN = originalToken;
    } else {
      delete process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN;
    }
  });

  it('rejects requests when registration token is missing', () => {
    delete process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN;
    const guard = new RegistrationTokenGuard();

    expect(() => guard.canActivate(createContext({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('allows requests with a valid header token', () => {
    process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN = 'admin-token';
    const guard = new RegistrationTokenGuard();

    const result = guard.canActivate(
      createContext({ 'x-admin-token': 'admin-token' }),
    );
    expect(result).toBe(true);
  });

  it('rejects invalid tokens', () => {
    process.env.SERVICE_ACCOUNT_REGISTRATION_TOKEN = 'admin-token';
    const guard = new RegistrationTokenGuard();

    expect(() =>
      guard.canActivate(createContext({ 'x-admin-token': 'wrong' })),
    ).toThrow(UnauthorizedException);
  });
});
