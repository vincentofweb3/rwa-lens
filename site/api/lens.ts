import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DEFAULT_STALE_AFTER_SECONDS } from '../../src/analyzer.js';
import { CmcClient } from '../../src/cmc-client.js';
import { loadConfig } from '../../src/config.js';
import { FixtureDataSource, LiveDataSource } from '../../src/data-source.js';
import { RwaLensService } from '../../src/service.js';
import type { LensBundle } from '../../src/types.js';

export const DEFAULT_ASSET_IDS = [1, 3, 7, 2, 4];
const CACHE_TTL_MS = 60_000;
const FIXTURE_DIR = join(process.cwd(), 'fixtures', 'live');

interface CacheEntry {
  expiresAt: number;
  body: unknown;
}

let cache: CacheEntry | null = null;

function parseAssetIds(raw: string | null): number[] {
  if (raw === null || raw.trim().length === 0) {
    return DEFAULT_ASSET_IDS;
  }
  const ids = raw
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => !Number.isNaN(value));
  return ids.length > 0 ? ids : DEFAULT_ASSET_IDS;
}

export async function buildLensResponse(
  assetIds: number[],
): Promise<{ source: 'live' | 'recorded-snapshot'; bundles: LensBundle[]; note: string }> {
  const config = loadConfig();
  const now = Date.now();
  const options = { now, staleAfterSeconds: DEFAULT_STALE_AFTER_SECONDS };

  if (config.apiKey === null) {
    const source = new FixtureDataSource(FIXTURE_DIR);
    const service = new RwaLensService(source);
    const manifest = await source.manifest();
    const evaluatedAt = Date.parse(manifest.recordedAt);
    const bundles = await service.compareAssets(assetIds, {
      ...options,
      now: Number.isNaN(evaluatedAt) ? now : evaluatedAt,
    });
    return {
      source: 'recorded-snapshot',
      bundles,
      note: `CMC_PRO_API_KEY is not set on this deployment. Returning the recorded snapshot from fixtures/live (captured ${manifest.recordedAt}) instead of failing.`,
    };
  }

  const service = new RwaLensService(new LiveDataSource(new CmcClient(config)));
  const bundles = await service.compareAssets(assetIds, options);
  return { source: 'live', bundles, note: 'Live call to the CoinMarketCap Pro API.' };
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const assetIds = parseAssetIds(url.searchParams.get('assets'));
    const cacheKey = assetIds.join(',');
    const cached = cache;
    if (cached !== null && cached.expiresAt > Date.now()) {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.setHeader('cache-control', 'public, max-age=0, s-maxage=60');
      res.end(JSON.stringify(cached.body));
      return;
    }

    const result = await buildLensResponse(assetIds);
    const body = { generatedAt: new Date().toISOString(), cacheKey, ...result };
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, body };

    res.statusCode = 200;
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=60');
    res.end(JSON.stringify(body));
  } catch (error: unknown) {
    res.statusCode = 502;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        note: 'The CMC API call failed. The key is never included in this message.',
      }),
    );
  }
}
