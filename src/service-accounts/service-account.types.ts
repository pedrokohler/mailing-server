export interface ServiceAccountSesAccountConfig {
  id: string;
  displayName?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  configurationSetName?: string;
  defaultCharset?: string;
}

export interface ServiceAccountMailSettings {
  /** Default sender address used when a request omits the `from` field. */
  defaultFrom?: string;
  /** Optional allow list of sender identities that callers may use. */
  allowedFroms?: string[];
  replyTo?: string[];
  defaultTo?: string[];
  defaultCc?: string[];
  defaultBcc?: string[];
}

export interface ServiceAccount {
  id: string;
  displayName?: string;
  defaultSesAccountId: string;
  sesAccounts: ServiceAccountSesAccountConfig[];
  mail: ServiceAccountMailSettings;
}

export interface ServiceAccountPayload {
  defaultSesAccountId: string;
  sesAccounts: ServiceAccountSesAccountConfig[];
  mail: ServiceAccountMailSettings;
}
