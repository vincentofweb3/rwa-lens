import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  CmcApiError,
  RWA_ENDPOINTS,
  describeFailure,
  type CmcClient,
  type CmcRequestTrace,
  type RwaEndpointName,
} from './cmc-client.js';
import {
  normalizeAssetMarkets,
  normalizeAssetQuotes,
  normalizeAssets,
  normalizeHistorical,
} from './normalize.js';
import { readManifest, type ManifestEntry, type RecordingManifest } from './recording.js';
import type {
  AssetMarkets,
  AssetQuote,
  HistoricalPoint,
  Provenance,
  RwaAsset,
  SourceRef,
} from './types.js';

export const HISTORY_INTERVAL = 'daily';
export const HISTORY_COUNT = 90;

export interface RwaDataSource {
  listAssets(): Promise<RwaAsset[]>;
  getAssetQuote(assetId: number): Promise<AssetQuote | null>;
  getMarkets(assetId: number): Promise<AssetMarkets>;
  getHistory(assetId: number): Promise<HistoricalPoint[]>;
  provenance(assetId: number): Provenance;
}

function requestedAssetId(entry: ManifestEntry): number | null {
  const raw = entry.params['rwa_id'];
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function emptyMarkets(assetId: number, unavailableReason: string | null = null): AssetMarkets {
  return { assetId, pairs: [], quotes: [], unavailableReason };
}

function traceFor(
  traces: readonly CmcRequestTrace[],
  endpoint: string,
  assetId: number,
): SourceRef | null {
  const trace = [...traces]
    .reverse()
    .find(
      (candidate) =>
        candidate.endpoint === endpoint && String(candidate.params['rwa_id']) === String(assetId),
    );
  return trace === undefined
    ? null
    : { endpoint: trace.endpoint, params: trace.params, fetchedAt: trace.fetchedAt };
}

export class LiveDataSource implements RwaDataSource {
  constructor(private readonly client: CmcClient) {}

  async listAssets(): Promise<RwaAsset[]> {
    return this.client.getAssets({ limit: 250 });
  }

  async getAssetQuote(assetId: number): Promise<AssetQuote | null> {
    return this.client.getAssetQuote(assetId);
  }

  async getMarkets(assetId: number): Promise<AssetMarkets> {
    try {
      return await this.client.getMarketPairs(assetId);
    } catch (error: unknown) {
      if (error instanceof CmcApiError) {
        return emptyMarkets(assetId, error.describe());
      }
      throw error;
    }
  }

  async getHistory(assetId: number): Promise<HistoricalPoint[]> {
    return this.client.getHistoricalQuotes(assetId, {
      interval: HISTORY_INTERVAL,
      count: HISTORY_COUNT,
    });
  }

  provenance(assetId: number): Provenance {
    const traces = this.client.traces;
    const fallback = (endpoint: string): SourceRef => ({
      endpoint,
      params: { rwa_id: assetId },
      fetchedAt: new Date().toISOString(),
    });
    const refFor = (endpoint: string): SourceRef =>
      traceFor(traces, endpoint, assetId) ?? fallback(endpoint);
    return {
      quote: refFor(RWA_ENDPOINTS.quotesLatest),
      pairs: refFor(RWA_ENDPOINTS.marketPairs),
      history: refFor(RWA_ENDPOINTS.quotesHistorical),
    };
  }
}

interface LoadedEntry {
  entry: ManifestEntry;
  payload: unknown;
}

export class FixtureDataSource implements RwaDataSource {
  private loaded: Promise<{ manifest: RecordingManifest; entries: LoadedEntry[] }> | null =
    null;
  private readonly matches = new Map<string, ManifestEntry>();

  constructor(readonly directory: string) {}

  manifest(): Promise<RecordingManifest> {
    return this.load().then((state) => state.manifest);
  }

  private load(): Promise<{ manifest: RecordingManifest; entries: LoadedEntry[] }> {
    this.loaded ??= this.readAll();
    return this.loaded;
  }

  private async readAll(): Promise<{ manifest: RecordingManifest; entries: LoadedEntry[] }> {
    const manifest = await readManifest(this.directory);
    const entries = await Promise.all(
      manifest.entries.map(async (entry) =>
        entry.ok && entry.file !== null
          ? {
              entry,
              payload: JSON.parse(
                await readFile(join(this.directory, entry.file), 'utf8'),
              ) as unknown,
            }
          : null,
      ),
    );
    return { manifest, entries: entries.filter((loaded) => loaded !== null) };
  }

  private async entriesFor(endpoint: RwaEndpointName): Promise<LoadedEntry[]> {
    const state = await this.load();
    return state.entries.filter((loaded) => loaded.entry.endpoint === endpoint);
  }

  private remember(endpoint: RwaEndpointName, assetId: number, entry: ManifestEntry): void {
    this.matches.set(`${endpoint}:${assetId}`, entry);
  }

  async listAssets(): Promise<RwaAsset[]> {
    for (const endpoint of ['assetsList', 'map'] as const) {
      const [first] = await this.entriesFor(endpoint);
      if (first !== undefined) {
        return normalizeAssets(first.payload);
      }
    }
    return [];
  }

  async getAssetQuote(assetId: number): Promise<AssetQuote | null> {
    for (const loaded of await this.entriesFor('quotesLatest')) {
      const quote = normalizeAssetQuotes(loaded.payload).find(
        (candidate) => candidate.asset.id === assetId,
      );
      if (quote !== undefined) {
        this.remember('quotesLatest', assetId, loaded.entry);
        return quote;
      }
    }
    return null;
  }

  async getMarkets(assetId: number): Promise<AssetMarkets> {
    for (const loaded of await this.entriesFor('marketPairs')) {
      const markets = normalizeAssetMarkets(loaded.payload, requestedAssetId(loaded.entry));
      const pairs = markets.pairs.filter((pair) => pair.assetId === assetId);
      if (pairs.length > 0) {
        this.remember('marketPairs', assetId, loaded.entry);
        const pairIds = new Set(pairs.map((pair) => pair.id));
        return {
          assetId,
          pairs,
          quotes: markets.quotes.filter((quote) => pairIds.has(quote.marketPairId)),
          unavailableReason: null,
        };
      }
    }
    return emptyMarkets(assetId, await this.failedMarketPairsReason(assetId));
  }

  private async failedMarketPairsReason(assetId: number): Promise<string | null> {
    const { manifest } = await this.load();
    const failed = manifest.entries.find(
      (entry) =>
        entry.endpoint === 'marketPairs' &&
        !entry.ok &&
        (requestedAssetId(entry) === null || requestedAssetId(entry) === assetId),
    );
    return failed === undefined
      ? null
      : describeFailure(failed.httpStatus, failed.errorCode, failed.errorMessage);
  }

  async getHistory(assetId: number): Promise<HistoricalPoint[]> {
    for (const loaded of await this.entriesFor('quotesHistorical')) {
      const points = normalizeHistorical(loaded.payload, requestedAssetId(loaded.entry)).filter(
        (point) => point.assetId === assetId,
      );
      if (points.length > 0) {
        this.remember('quotesHistorical', assetId, loaded.entry);
        return points;
      }
    }
    return [];
  }

  async analyzableAssetIds(): Promise<number[]> {
    const ids = new Set<number>();
    for (const loaded of await this.entriesFor('quotesLatest')) {
      for (const quote of normalizeAssetQuotes(loaded.payload)) {
        if (quote.tokens.length > 0) {
          ids.add(quote.asset.id);
        }
      }
    }
    for (const loaded of await this.entriesFor('marketPairs')) {
      for (const pair of normalizeAssetMarkets(loaded.payload, requestedAssetId(loaded.entry))
        .pairs) {
        ids.add(pair.assetId);
      }
    }
    return [...ids];
  }

  provenance(assetId: number): Provenance {
    const refFor = (endpoint: RwaEndpointName): SourceRef => {
      const entry = this.matches.get(`${endpoint}:${assetId}`);
      if (entry === undefined) {
        return {
          endpoint: `fixture://${this.directory}/missing:${endpoint}`,
          params: { rwa_id: assetId },
          fetchedAt: '',
        };
      }
      return {
        endpoint: `fixture://${this.directory}/${entry.file ?? `missing:${endpoint}`}`,
        params: entry.params,
        fetchedAt: entry.recordedAt,
      };
    };
    return {
      quote: refFor('quotesLatest'),
      pairs: refFor('marketPairs'),
      history: refFor('quotesHistorical'),
    };
  }
}
