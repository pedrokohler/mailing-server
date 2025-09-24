import { SendEmailMessageDto } from './dto/send-email-request.dto';
import { ServiceAccount } from '../service-accounts/service-account.types';

export interface TemplateContext extends Record<string, unknown> {
  account: ServiceAccount;
  message: SendEmailMessageDto;
}

export const buildTemplateContext = (
  account: ServiceAccount,
  message: SendEmailMessageDto,
): TemplateContext => ({
  account,
  message,
  ...(message.variables ?? {}),
});

export const renderTemplate = (template: string | undefined, context: TemplateContext): string | undefined => {
  if (!template) {
    return undefined;
  }

  const tokenRegex = /{{\s*([^}\s][^}]*)\s*}}/g;
  return template.replace(tokenRegex, (_match, token: string) => {
    const value = resolvePath(context, token.trim());
    if (value === null || value === undefined) {
      return '';
    }
    return String(value);
  });
};

const resolvePath = (source: Record<string, unknown>, token: string): unknown => {
  const segments = token.split('.');
  let current: unknown = source;

  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }

    if (typeof current !== 'object') {
      return undefined;
    }

    current = (current as Record<string, unknown>)[segment];
  }

  return current;
};
