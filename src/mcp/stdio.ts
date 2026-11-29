export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: JsonRpcError;
}

export type RpcHandler = (params: unknown) => unknown;

export const JSON_RPC_PARSE_ERROR = -32700;
export const JSON_RPC_INVALID_REQUEST = -32600;
export const JSON_RPC_METHOD_NOT_FOUND = -32601;
export const JSON_RPC_INTERNAL_ERROR = -32603;

export class McpStdioServer {
  constructor(
    private readonly handlers: Record<string, RpcHandler>,
    private readonly serverInfo: { name: string; version: string },
  ) {}

  async handle(message: unknown): Promise<JsonRpcResponse | null> {
    if (typeof message !== 'object' || message === null) {
      return this.error(null, JSON_RPC_INVALID_REQUEST, 'invalid request');
    }
    const request = message as Partial<JsonRpcRequest>;
    if (request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return this.error(
        typeof request.id === 'string' || typeof request.id === 'number'
          ? request.id
          : null,
        JSON_RPC_INVALID_REQUEST,
        'invalid request',
      );
    }
    const id =
      typeof request.id === 'string' || typeof request.id === 'number'
        ? request.id
        : null;
    if (request.id === undefined) {
      return null;
    }
    const handler = this.handlers[request.method];
    if (handler === undefined) {
      return this.error(id, JSON_RPC_METHOD_NOT_FOUND, `unknown method ${request.method}`);
    }
    try {
      const result = await handler(request.params ?? {});
      return { jsonrpc: '2.0', id, result };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return this.error(id, JSON_RPC_INTERNAL_ERROR, message);
    }
  }

  describe(): { protocolVersion: string; capabilities: unknown; serverInfo: unknown } {
    return {
      protocolVersion: '2024-11-05',
      capabilities: { tools: { listChanged: false } },
      serverInfo: this.serverInfo,
    };
  }

  private error(
    id: string | number | null,
    code: number,
    message: string,
  ): JsonRpcResponse {
    return { jsonrpc: '2.0', id, error: { code, message } };
  }
}

export function startStdio(server: McpStdioServer): void {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex >= 0) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf('\n');
      if (line.length === 0) {
        continue;
      }
      void dispatch(server, line);
    }
  });
  process.stdin.resume();
}

async function dispatch(server: McpStdioServer, line: string): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    const response: JsonRpcResponse = {
      jsonrpc: '2.0',
      id: null,
      error: { code: JSON_RPC_PARSE_ERROR, message: 'parse error' },
    };
    process.stdout.write(`${JSON.stringify(response)}\n`);
    return;
  }
  const response = await server.handle(parsed);
  if (response !== null) {
    process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}
