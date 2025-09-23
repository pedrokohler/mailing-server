export interface ServiceAccountSesConfig {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  configurationSetName?: string;
  defaultCharset?: string;
}

export interface ServiceAccountTemplateConfig {
  subject: string;
  html?: string;
  text?: string;
  charset?: string;
}

export interface ServiceAccountMailConfig {
  from: string;
  replyTo?: string[];
  defaultTo?: string[];
  defaultCc?: string[];
  defaultBcc?: string[];
  template: ServiceAccountTemplateConfig;
}

export interface ServiceAccount {
  /**
   * Identifier for log messages and client configuration.
   */
  id: string;
  /**
   * API key shared with the downstream service. Used for authentication.
   */
  apiKey: string;
  /**
   * Descriptive name to help with debugging.
   */
  displayName?: string;
  ses: ServiceAccountSesConfig;
  mail: ServiceAccountMailConfig;
}
