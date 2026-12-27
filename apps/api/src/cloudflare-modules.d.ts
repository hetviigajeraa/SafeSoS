declare module 'cloudflare:node' { export function handleAsNodeRequest(port: number, req: Request): Promise<Response> }
declare module 'cloudflare:workers' { export class DurableObject<E> { constructor(ctx: unknown, env: E); protected env: E } }
