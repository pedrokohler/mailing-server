import 'reflect-metadata';

import { httpServerHandler } from 'cloudflare:node';
import { bootstrap } from './main';

let started: Promise<void> | null = null;
const ensure = () => (started ??= bootstrap());

const bridge = httpServerHandler({ port: 8080 });

export default {
  async fetch(req: Request, env: unknown, ctx: unknown) {
    await ensure(); // never do I/O before a request
    return bridge(req, env, ctx);
  },
};
