import { AsyncTtlCache } from './cache.js';
import type { CmcConfig } from './config.js';
import {
  apiErrorCode,
  payloadStatus,
  pickString,
  normalizeAssetMarkets,
  normalizeAssetQuotes,
  normalizeAssets,
  normalizeHistorical,
  normalizeIssuer,
  normalizeIssuers,
  normalizeOhlcvCandles,
} from './normalize.js';
import type {
  AssetMarkets,
  AssetQuote,
  HistoricalPoint,
  Issuer,
  OhlcvCandle,
  RwaAsset,
} from './types.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type QueryParams = Record<string, string | number | undefined>;

export const RWA_ENDPOINTS = {
  map: '/v5/real-world-assets/map',
  info: '/v5/real-world-assets/info',
  assetsList: '/v5/real-world-assets/assets/list',
  quotesLatest: '/v5/real-world-assets/quotes/latest',
  quotesHistorical: '/v5/real-world-assets/quotes/historical',
  marketPairs: '/v5/real-world-assets/market-pairs/list',
  issuersList: '/v5/real-world-assets/issuers/list',
  issuer: '/v5/real-world-assets/issuers',
} as const;

export type RwaEndpointName = keyof typeof RWA_ENDPOINTS;

export const CRYPTO_ENDPOINTS = {
  ohlcvHistorical: '/v5/cryptocurrency/ohlcv/historical',
} as const;

export type CryptoEndpointName = keyof typeof CRYPTO_ENDPOINTS;

export const MAX_PAGE_LIMIT = 250;
export const MAX_OHLCV_COUNT = 10_000;

export class CmcApiError extends Error {
  constructor(
    readonly status: number,
    readonly endpoint: string,
    readonly body: string,
    readonly errorCode: string | null = null,
    readonly errorMessage: string | null = null,
  ) {
    super(
      `CMC request failed with status ${status}${errorCode === null ? '' : ` (error_code ${errorCode})`} on ${endpoint}`,
    );
    this.name = 'CmcApiError';
  }

  describe(): string {
    return describeFailure(this.status, this.errorCode, this.errorMessage);
  }
}

export function describeFailure(
  status: number | null,
  errorCode: string | null,
  errorMessage: string | null,
): string {
  const parts = [
    status === null ? 'no HTTP response' : `HTTP ${status}`,
    errorCode === null ? null : `error_code ${errorCode}`,
  ].filter((part) => part !== null);
  const message = errorMessage === null || errorMessage.length === 0 ? '' : `: ${errorMessage}`;
  return `${parts.join(' ')}${message}`;
}

export class MissingApiKeyError extends Error {
  constructor() {
    super(
      'CMC_PRO_API_KEY is not set. Live calls need a CoinMarketCap Pro API key; offline runs use fixtures.',
    );
    this.name = 'MissingApiKeyError';
  }
}

export interface CmcRequestTrace {
  endpoint: string;
  params: QueryParams;
  fetchedAt: string;
  status: number;
}

export interface RawResponse {
  path: string;
  params: QueryParams;
  url: string;
  status: number;
  body: string;
  fetchedAt: string;
}

export interface AssetListOptions {
  limit?: number;
  start?: number;
  sort?: string;
}

export interface HistoricalOptions {
  interval?: string;
  timeStart?: string;
  timeEnd?: string;
  count?: number;
}

export function definedParams(params: QueryParams): Record<string, string | number> {
  const defined: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      defined[key] = value;
    }
  }
  return defined;
}

export function parseJsonBody(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

function clampLimit(limit: number | undefined): number | undefined {
  return limit === undefined ? undefined : Math.min(Math.max(1, limit), MAX_PAGE_LIMIT);
}

export class CmcClient {
  readonly traces: CmcRequestTrace[] = [];

  constructor(
    private readonly config: CmcConfig,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly cache: AsyncTtlCache<unknown> = new AsyncTtlCache<unknown>(
      config.cacheTtlMs,
    ),
  ) {}

  get hasApiKey(): boolean {
    return this.config.apiKey !== null;
  }

  buildUrl(path: string, params: QueryParams): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(definedParams(params))) {
      search.set(key, String(value));
    }
    const query = search.toString();
    return `${this.config.baseUrl}${path}${query.length > 0 ? `?${query}` : ''}`;
  }

  async getAssets(options: AssetListOptions = {}): Promise<RwaAsset[]> {
    const payload = await this.getRaw(RWA_ENDPOINTS.assetsList, {
      limit: clampLimit(options.limit),
      start: options.start,
      sort: options.sort,
    });
    return normalizeAssets(payload);
  }

  async getAssetQuote(rwaId: number): Promise<AssetQuote | null> {
    const payload = await this.getRaw(RWA_ENDPOINTS.quotesLatest, { rwa_id: rwaId });
    return normalizeAssetQuotes(payload).find((quote) => quote.asset.id === rwaId) ?? null;
  }

  async getMarketPairs(rwaId: number, limit = 100): Promise<AssetMarkets> {
    const payload = await this.getRaw(RWA_ENDPOINTS.marketPairs, {
      rwa_id: rwaId,
      limit: clampLimit(limit),
    });
    return normalizeAssetMarkets(payload, rwaId);
  }

  async getHistoricalQuotes(
    rwaId: number,
    options: HistoricalOptions = {},
  ): Promise<HistoricalPoint[]> {
    const payload = await this.getRaw(RWA_ENDPOINTS.quotesHistorical, {
      rwa_id: rwaId,
      interval: options.interval,
      time_start: options.timeStart,
      time_end: options.timeEnd,
      count: options.count,
    });
    return normalizeHistorical(payload, rwaId).filter((point) => point.assetId === rwaId);
  }

  async getIssuers(limit = 100): Promise<Issuer[]> {
    const payload = await this.getRaw(RWA_ENDPOINTS.issuersList, {
      limit: clampLimit(limit),
    });
    return normalizeIssuers(payload);
  }

  async getIssuer(issuerId: string): Promise<Issuer | null> {
    const payload = await this.getRaw(RWA_ENDPOINTS.issuer, { issuer_id: issuerId });
    return normalizeIssuer(payload);
  }

  async getOhlcvHistorical(
    cryptoId: number,
    options: { interval?: string; count?: number } = {},
  ): Promise<OhlcvCandle[]> {
    const count = options.count === undefined
      ? undefined
      : Math.min(Math.max(1, options.count), MAX_OHLCV_COUNT);
    const payload = await this.getRaw(CRYPTO_ENDPOINTS.ohlcvHistorical, {
      id: cryptoId,
      interval: options.interval ?? '1d',
      count,
    });
    return normalizeOhlcvCandles(payload);
  }

  async requestRaw(path: string, params: QueryParams): Promise<RawResponse> {
    const apiKey = this.config.apiKey;
    if (apiKey === null) {
      throw new MissingApiKeyError();
    }
    const url = this.buildUrl(path, params);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'X-CMC_PRO_API_KEY': apiKey,
        },
        signal: controller.signal,
      });
      return {
        path,
        params,
        url,
        status: response.status,
        body: await response.text(),
        fetchedAt: new Date().toISOString(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async getRaw(path: string, params: QueryParams): Promise<unknown> {
    if (this.config.apiKey === null) {
      throw new MissingApiKeyError();
    }
    const cacheKey = this.buildUrl(path, params);
    return this.cache.resolve(cacheKey, async () => {
      const raw = await this.requestRaw(path, params);
      const parsed = parseJsonBody(raw.body);
      const errorCode = apiErrorCode(parsed);
      if (raw.status < 200 || raw.status >= 300 || parsed === null || errorCode !== null) {
        const status = payloadStatus(parsed);
        throw new CmcApiError(
          raw.status,
          path,
          raw.body,
          errorCode,
          status === null ? null : pickString(status, ['error_message']),
        );
      }
      this.traces.push({
        endpoint: path,
        params,
        fetchedAt: raw.fetchedAt,
        status: raw.status,
      });
      return parsed;
    });
  }
}
