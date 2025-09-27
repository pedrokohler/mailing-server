import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CloudflareKvClient } from './cloudflare-kv.client';
import { CLOUDFLARE_KV_CONFIG } from './cloudflare-kv.tokens';
import { CloudflareKvConfig } from './cloudflare-kv.config';

const ACCOUNT_ID_ENV = 'CLOUDFLARE_ACCOUNT_ID';
const NAMESPACE_ID_ENV = 'CLOUDFLARE_KV_NAMESPACE_ID';
const API_TOKEN_ENV = 'CLOUDFLARE_API_TOKEN';
const BASE_URL_ENV = 'CLOUDFLARE_API_BASE_URL';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: CLOUDFLARE_KV_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): CloudflareKvConfig => {
        const accountId = configService.get<string>(ACCOUNT_ID_ENV);
        const namespaceId = configService.get<string>(NAMESPACE_ID_ENV);
        const apiToken = configService.get<string>(API_TOKEN_ENV);
        const baseUrl = configService.get<string>(BASE_URL_ENV);

        if (!accountId || !namespaceId || !apiToken) {
          throw new Error(
            `Missing Cloudflare KV configuration. Ensure ${ACCOUNT_ID_ENV}, ${NAMESPACE_ID_ENV}, and ${API_TOKEN_ENV} are set.`,
          );
        }

        return {
          accountId,
          namespaceId,
          apiToken,
          baseUrl: baseUrl?.trim() || undefined,
        };
      },
    },
    CloudflareKvClient,
  ],
  exports: [CloudflareKvClient],
})
export class CloudflareKvModule {}
