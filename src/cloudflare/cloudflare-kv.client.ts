import { Inject, Injectable } from '@nestjs/common';
import { CloudflareKvConfig } from './cloudflare-kv.config';
import { CLOUDFLARE_KV_CONFIG } from './cloudflare-kv.tokens';

export class CloudflareKvError extends Error {
  constructor(message: string, public readonly status?: number, public readonly cause?: unknown) {
    super(message);
  }
}

@Injectable()
export class CloudflareKvClient {
  private readonly apiEndpoint: string;

  constructor(
    @Inject(CLOUDFLARE_KV_CONFIG)
    private readonly config: CloudflareKvConfig,
  ) {
    const baseUrl = config.baseUrl ?? 'https://api.cloudflare.com/client/v4';
    this.apiEndpoint = `${baseUrl.replace(/\/$/, '')}/accounts/${config.accountId}/storage/kv/namespaces/${config.namespaceId}`;
  }

  async getValue(key: string): Promise<string | undefined> {
    const response = await this.fetchFromKv(key, { method: 'GET' });
    if (response.status === 404) {
      return undefined;
    }

    if (!response.ok) {
      throw new CloudflareKvError(`Failed to read key ${key} from Cloudflare KV`, response.status);
    }

    return response.text();
  }

  async putValue(key: string, value: string): Promise<void> {
    const response = await this.fetchFromKv(key, {
      method: 'PUT',
      body: value,
      headers: {
        'Content-Type': 'text/plain',
      },
    });

    if (!response.ok) {
      throw new CloudflareKvError(`Failed to persist key ${key} to Cloudflare KV`, response.status);
    }
  }

  async deleteValue(key: string): Promise<void> {
    const response = await this.fetchFromKv(key, { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
      throw new CloudflareKvError(`Failed to delete key ${key} from Cloudflare KV`, response.status);
    }
  }

  private async fetchFromKv(
    key: string,
    init: NonNullable<Parameters<typeof fetch>[1]>,
  ): Promise<Awaited<ReturnType<typeof fetch>>> {
    const url = `${this.apiEndpoint}/values/${encodeURIComponent(key)}`;
    const headers = {
      Authorization: `Bearer ${this.config.apiToken}`,
      'Cache-Control': 'no-cache',
      ...(init?.headers as Record<string, string> | undefined),
    };

    return fetch(url, { ...init, headers });
  }
}
