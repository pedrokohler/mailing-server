declare module 'cloudflare:node' {
  export function httpServerHandler(opts: {
    port: number;
  }): (
    request: Request,
    env: unknown,
    ctx: unknown,
  ) => Promise<Response> | Response;
}
