import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FixtureDataSource } from '../src/data-source.js';
import { createServer, TOOL_DEFINITIONS } from '../src/mcp/server.js';

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url));

function server() {
  return createServer(new FixtureDataSource(fixturesDir));
}

describe('mcp server', () => {
  it('answers initialize with protocol and server info', async () => {
    const response = await server().handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {},
    });
    expect(response?.result).toMatchObject({
      protocolVersion: '2024-11-05',
      serverInfo: { name: 'rwa-lens' },
    });
  });

  it('lists the tools with json schemas', async () => {
    const response = await server().handle({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const result = response?.result as { tools: { name: string; inputSchema: unknown }[] };
    expect(result.tools).toHaveLength(TOOL_DEFINITIONS.length);
    expect(result.tools.map((tool) => tool.name)).toContain('rwa_lens');
  });

  it('calls the lens tool and returns json content', async () => {
    const response = await server().handle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'rwa_lens', arguments: { asset_id: 1 } },
    });
    const result = response?.result as { content: { type: string; text: string }[] };
    expect(result.content[0]?.type).toBe('text');
    const payload = JSON.parse(result.content[0]?.text ?? '{}') as {
      lens: { assetId: number };
    };
    expect(payload.lens.assetId).toBe(1);
  });

  it('reports an unknown method as an error', async () => {
    const response = await server().handle({
      jsonrpc: '2.0',
      id: 4,
      method: 'does/not/exist',
    });
    expect(response?.error?.code).toBe(-32601);
  });

  it('does not answer notifications', async () => {
    const response = await server().handle({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(response).toBeNull();
  });

  it('reports a missing required argument as an error', async () => {
    const response = await server().handle({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'rwa_lens', arguments: {} },
    });
    expect(response?.error).toBeDefined();
  });
});
