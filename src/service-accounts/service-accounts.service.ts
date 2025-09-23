import { Injectable, Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { ServiceAccount } from './service-account.types';

@Injectable()
export class ServiceAccountsService {
  private readonly logger = new Logger(ServiceAccountsService.name);
  private readonly accountsByApiKey: Map<string, ServiceAccount> = new Map();
  private readonly accountsById: Map<string, ServiceAccount> = new Map();

  constructor() {
    const accounts = this.loadAccountsFromEnvironment();
    for (const account of accounts) {
      if (this.accountsById.has(account.id)) {
        throw new Error(`Duplicate service account id detected: ${account.id}`);
      }
      if (this.accountsByApiKey.has(account.apiKey)) {
        throw new Error(`Duplicate service account apiKey detected for account ${account.id}`);
      }
      this.accountsById.set(account.id, account);
      this.accountsByApiKey.set(account.apiKey, account);
    }
    this.logger.log(`Loaded ${accounts.length} service account(s)`);
  }

  findByApiKey(apiKey: string): ServiceAccount | undefined {
    return this.accountsByApiKey.get(apiKey);
  }

  private loadAccountsFromEnvironment(): ServiceAccount[] {
    const data = this.readConfigurationSource();
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch (error) {
      throw new Error('SERVICE_ACCOUNTS configuration is not valid JSON');
    }

    if (!Array.isArray(parsed)) {
      throw new Error('SERVICE_ACCOUNTS must be a JSON array of service account definitions');
    }

    for (const account of parsed) {
      this.validateAccount(account);
    }

    return parsed as ServiceAccount[];
  }

  private readConfigurationSource(): string {
    if (process.env.SERVICE_ACCOUNTS) {
      return process.env.SERVICE_ACCOUNTS;
    }

    const filePath = process.env.SERVICE_ACCOUNTS_FILE;
    if (!filePath) {
      throw new Error(
        'Missing configuration. Provide SERVICE_ACCOUNTS or SERVICE_ACCOUNTS_FILE environment variable.',
      );
    }

    const resolved = isAbsolute(filePath) ? filePath : join(process.cwd(), filePath);

    return readFileSync(resolved, 'utf8');
  }

  private validateAccount(account: unknown): void {
    if (!account || typeof account !== 'object') {
      throw new Error('Each service account entry must be an object');
    }

    const requiredStrings: Array<[keyof ServiceAccount, string]> = [
      ['id', 'Service account id is required'],
      ['apiKey', 'Service account apiKey is required'],
    ];

    for (const [key, message] of requiredStrings) {
      if (typeof (account as ServiceAccount)[key] !== 'string') {
        throw new Error(message);
      }
    }

    const ses = (account as ServiceAccount).ses;
    if (!ses || typeof ses !== 'object') {
      throw new Error(`Service account ${(<ServiceAccount>account).id} is missing the ses configuration`);
    }

    if (!ses.region || !ses.accessKeyId || !ses.secretAccessKey) {
      throw new Error(
        `Service account ${(<ServiceAccount>account).id} must define ses.region, ses.accessKeyId and ses.secretAccessKey`,
      );
    }

    const mail = (account as ServiceAccount).mail;
    if (!mail || typeof mail !== 'object') {
      throw new Error(`Service account ${(<ServiceAccount>account).id} is missing the mail configuration`);
    }

    if (typeof mail.from !== 'string' || mail.from.length === 0) {
      throw new Error(`Service account ${(<ServiceAccount>account).id} must define mail.from`);
    }

    if (!mail.template || typeof mail.template !== 'object') {
      throw new Error(`Service account ${(<ServiceAccount>account).id} must define mail.template`);
    }

    const template = mail.template;
    if (typeof template.subject !== 'string' || template.subject.length === 0) {
      throw new Error(`Service account ${(<ServiceAccount>account).id} must define mail.template.subject`);
    }

    if (!template.html && !template.text) {
      throw new Error(
        `Service account ${(<ServiceAccount>account).id} must define at least one of mail.template.html or mail.template.text`,
      );
    }
  }
}
