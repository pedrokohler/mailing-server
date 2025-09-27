import 'reflect-metadata';

import { httpServerHandler } from 'cloudflare:node';
import { bootstrap } from './main';

const WORKER_PORT = 8080;

let started: Promise<void> | null = null;
const ensure = () => (started ??= bootstrap({ port: WORKER_PORT }).then(() => undefined));

const bridge = httpServerHandler({ port: WORKER_PORT });

const callBridge = (req: Request, env: unknown, ctx: unknown) => {
  if (typeof bridge === 'function') {
    return bridge(req, env, ctx);
  }

  if (typeof bridge.fetch === 'function') {
    return bridge.fetch(req, env, ctx);
  }

  throw new TypeError('Unsupported httpServerHandler return value');
};

export default {
  async fetch(req: Request, env: unknown, ctx: unknown) {
    await ensure(); // never do I/O before a request
    return callBridge(req, env, ctx);
  },
};
