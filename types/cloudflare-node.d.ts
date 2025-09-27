declare module 'cloudflare:node' {
  export type HttpServerBridge =
    | ((request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response)
    | {
        fetch(
          request: Request,
          env: unknown,
          ctx: unknown,
        ): Promise<Response> | Response;
      };

  export function httpServerHandler(opts: {
    port: number;
  }): HttpServerBridge;
}
