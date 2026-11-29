import { DEFAULT_STALE_AFTER_SECONDS, type AnalysisOptions } from '../analyzer.js';
import { CmcClient } from '../cmc-client.js';
import { loadConfig, loadEnvFileIfPresent } from '../config.js';
import { FixtureDataSource, LiveDataSource, type RwaDataSource } from '../data-source.js';
import { RwaLensService } from '../service.js';
import { McpStdioServer, startStdio, type RpcHandler } from './stdio.js';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'rwa_list_assets',
    description:
      'List the tokenized real-world assets available through the CoinMarketCap RWA endpoints.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rwa_lens',
    description:
      'Compute dispersion, volume concentration, quote freshness and historical volatility for one asset, with evidence receipts.',
    inputSchema: {
      type: 'object',
      properties: {
        asset_id: { type: 'integer', minimum: 1 },
        include_receipts: { type: 'boolean' },
      },
      required: ['asset_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'rwa_compare',
    description:
      'Compare the risk lens across several assets and return them ordered by risk score.',
    inputSchema: {
      type: 'object',
      properties: {
        asset_ids: {
          type: 'array',
          items: { type: 'integer', minimum: 1 },
          minItems: 2,
          maxItems: 20,
        },
      },
      required: ['asset_ids'],
      additionalProperties: false,
    },
  },
  {
    name: 'rwa_metric_explain',
    description:
      'Explain what each lens metric means, how it is computed and why it matters.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function asRecord(params: unknown): Record<string, unknown> {
  if (typeof params !== 'object' || params === null) {
    return {};
  }
  return params as Record<string, unknown>;
}

function readInteger(params: Record<string, unknown>, key: string): number {
  const value = params[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  throw new Error(`${key} is required and must be an integer`);
}

export function createHandlers(source: RwaDataSource): Record<string, RpcHandler> {
  const service = new RwaLensService(source);
  const options: AnalysisOptions = {
    now: Date.now(),
    staleAfterSeconds: DEFAULT_STALE_AFTER_SECONDS,
  };
  return {
    initialize: () => ({
      protocolVersion: '2024-11-05',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'rwa-lens', version: '0.1.0' },
    }),
    ping: () => ({}),
    'tools/list': () => ({ tools: TOOL_DEFINITIONS }),
    'tools/call': (params: unknown) => {
      const request = asRecord(params);
      const name = typeof request['name'] === 'string' ? request['name'] : '';
      const args = asRecord(request['arguments']);
      switch (name) {
        case 'rwa_list_assets': {
          const limit =
            typeof args['limit'] === 'number' ? args['limit'] : undefined;
          return service.listAssets().then((assets) => ({
            content: [{ type: 'text', text: JSON.stringify(assets.slice(0, limit ?? assets.length)) }],
          }));
        }
        case 'rwa_lens': {
          const assetId = readInteger(args, 'asset_id');
          return service.analyzeAsset(assetId, options).then((bundle) => {
            const payload =
              args['include_receipts'] === true
                ? bundle
                : { lens: bundle.lens, receiptHash: bundle.receiptHash };
            return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
          });
        }
        case 'rwa_compare': {
          const raw = args['asset_ids'];
          if (!Array.isArray(raw) || raw.length < 2) {
            throw new Error('asset_ids must be an array of at least two integers');
          }
          const ids = raw.map((value) => Number(value)).filter((value) => Number.isFinite(value));
          return service.compareAssets(ids, options).then((bundles) => {
            const ordered = [...bundles].sort(
              (left, right) => right.lens.riskScore - left.lens.riskScore,
            );
            return {
              content: [
                { type: 'text', text: JSON.stringify(ordered.map((bundle) => bundle.lens)) },
              ],
            };
          });
        }
        case 'rwa_metric_explain': {
          return {
            content: [{ type: 'text', text: JSON.stringify(service.explain()) }],
          };
        }
        default:
          throw new Error(`unknown tool ${name}`);
      }
    },
  };
}

export function createServer(source: RwaDataSource): McpStdioServer {
  return new McpStdioServer(createHandlers(source), {
    name: 'rwa-lens',
    version: '0.1.0',
  });
}

export function resolveSource(fixtureDirectory: string | undefined): RwaDataSource {
  if (fixtureDirectory !== undefined && fixtureDirectory.length > 0) {
    return new FixtureDataSource(fixtureDirectory);
  }
  return new LiveDataSource(new CmcClient(loadConfig()));
}

function main(): void {
  loadEnvFileIfPresent();
  const fixtureIndex = process.argv.indexOf('--fixture');
  const fixture =
    fixtureIndex >= 0 ? process.argv[fixtureIndex + 1] : undefined;
  startStdio(createServer(resolveSource(fixture)));
}

if (process.argv[1]?.endsWith('server.ts') === true) {
  main();
}
