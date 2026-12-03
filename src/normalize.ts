import type {
  AssetMarkets,
  AssetQuote,
  HistoricalPoint,
  Issuer,
  MarketPair,
  OhlcvCandle,
  PageInfo,
  Quote,
  RwaAsset,
  TokenQuote,
} from './types.js';

type JsonRecord = Record<string, unknown>;

const ASSET_COLLECTION_KEYS = ['rwa_assets', 'assets'] as const;
const PAIR_COLLECTION_KEYS = ['market_pairs', 'marketPairs', 'pairs'] as const;
const ISSUER_COLLECTION_KEYS = ['issuers'] as const;

const ASSET_ID_KEYS = ['rwa_id', 'id', 'asset_id', 'assetId'] as const;
const ROW_ASSET_ID_KEYS = ['rwa_id', 'asset_id', 'assetId'] as const;
const PAIR_ID_KEYS = ['market_id', 'id', 'market_pair_id', 'marketPairId'] as const;
const QUOTE_PAIR_ID_KEYS = [
  'market_id',
  'market_pair_id',
  'marketPairId',
  'pair_id',
  'market_pair',
] as const;
const PRICE_KEYS = ['price', 'last_price', 'close'] as const;
const VOLUME_KEYS = [
  'volume_24h',
  'volume_24h_quote',
  'volume24h',
  'volume_24h_usd',
  'volume_usd_24h',
  'volume',
] as const;
const UPDATED_KEYS = [
  'last_updated',
  'time_last_update',
  'timestamp',
  'updated_at',
  'last_updated_ts',
] as const;
const HISTORY_PRICE_KEYS = ['average_tokenized_price', 'price', 'close'] as const;
const HISTORY_TIME_KEYS = ['timestamp', 'time_start', 'time', 'date'] as const;
const HISTORY_VOLUME_KEYS = [
  'tokenized_volume_24h',
  'volume_24h',
  'volume',
  'market_volume',
] as const;
const REFERENCE_CURRENCY = 'USD';

export function asRecord(value: unknown): JsonRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as JsonRecord;
}

function isRecord(value: JsonRecord | null): value is JsonRecord {
  return value !== null;
}

function isPresent<T>(value: T | null): value is T {
  return value !== null;
}

export function pickNumber(
  source: JsonRecord,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}

export function pickString(
  source: JsonRecord,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

export function pickBoolean(
  source: JsonRecord,
  keys: readonly string[],
): boolean | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'boolean') {
      return value;
    }
  }
  return null;
}

export function pickArray(source: JsonRecord, keys: readonly string[]): unknown[] {
  for (const key of keys) {
    const value = source[key];
    if (Array.isArray(value)) {
      return value;
    }
  }
  return [];
}

function pickRecords(source: JsonRecord, keys: readonly string[]): JsonRecord[] {
  return pickArray(source, keys).map(asRecord).filter(isRecord);
}

function nestedString(
  source: JsonRecord,
  objectKey: string,
  keys: readonly string[],
): string | null {
  const nested = asRecord(source[objectKey]);
  return nested === null ? null : pickString(nested, keys);
}

export function payloadData(payload: unknown): unknown {
  const root = asRecord(payload);
  if (root === null) {
    return null;
  }
  return root['data'] ?? null;
}

export function payloadStatus(payload: unknown): JsonRecord | null {
  const root = asRecord(payload);
  if (root === null) {
    return null;
  }
  return asRecord(root['status']);
}

export function apiErrorCode(payload: unknown): string | null {
  const code = payloadStatus(payload)?.['error_code'];
  if (typeof code === 'number') {
    return code === 0 ? null : String(code);
  }
  if (typeof code === 'string') {
    const trimmed = code.trim();
    return trimmed === '' || trimmed === '0' ? null : trimmed;
  }
  return null;
}

export function payloadCreditCount(payload: unknown): number | null {
  const status = payloadStatus(payload);
  return status === null ? null : pickNumber(status, ['credit_count']);
}

export function payloadPage(payload: unknown): PageInfo {
  const data = asRecord(payloadData(payload));
  if (data === null) {
    return { totalSize: null, hasMore: null };
  }
  return {
    totalSize: pickNumber(data, ['total_size']),
    hasMore: pickBoolean(data, ['has_more']),
  };
}

export function dataRows(payload: unknown, collectionKeys: readonly string[]): JsonRecord[] {
  const data = payloadData(payload);
  if (Array.isArray(data)) {
    return data.map(asRecord).filter(isRecord);
  }
  const container = asRecord(data);
  return container === null ? [] : pickRecords(container, collectionKeys);
}

export function normalizeTimestamp(value: number | string | null): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    const millis = value > 1e12 ? value : value * 1000;
    const date = new Date(millis);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return normalizeTimestamp(Number(trimmed));
  }
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function pickTimestamp(source: JsonRecord, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' || typeof value === 'string') {
      const normalized = normalizeTimestamp(value);
      if (normalized !== null) {
        return normalized;
      }
    }
  }
  return null;
}

function toAsset(record: JsonRecord): RwaAsset | null {
  const id = pickNumber(record, ASSET_ID_KEYS);
  if (id === null) {
    return null;
  }
  return {
    id,
    name: pickString(record, ['name', 'asset_name']) ?? `asset-${id}`,
    symbol: pickString(record, ['symbol', 'ticker']) ?? '',
    slug: pickString(record, ['slug', 'rwa_slug']) ?? '',
    type: pickString(record, ['asset_type', 'type']) ?? 'unknown',
    rank: pickNumber(record, ['rwa_rank', 'rank']),
    hasTokens: pickBoolean(record, ['has_tokens', 'hasTokens']),
  };
}

export function normalizeAssets(payload: unknown): RwaAsset[] {
  return dataRows(payload, ASSET_COLLECTION_KEYS).map(toAsset).filter(isPresent);
}

function preferredQuote(record: JsonRecord, symbolKeys: readonly string[]): JsonRecord | null {
  const quotes = pickRecords(record, ['quotes']);
  return (
    quotes.find((quote) => pickString(quote, symbolKeys) === REFERENCE_CURRENCY) ??
    quotes[0] ??
    null
  );
}

function firstNumber(sources: readonly JsonRecord[], keys: readonly string[]): number | null {
  for (const source of sources) {
    const value = pickNumber(source, keys);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

function toTokenQuote(record: JsonRecord): TokenQuote | null {
  const cryptoId = pickNumber(record, ['crypto_id', 'id']);
  if (cryptoId === null) {
    return null;
  }
  const price = pickNumber(record, PRICE_KEYS);
  return {
    cryptoId,
    symbol: pickString(record, ['symbol']) ?? '',
    name: pickString(record, ['name']) ?? '',
    issuerId: pickString(record, ['issuer_id']),
    issuerName: pickString(record, ['issuer_name']) ?? 'unknown',
    price: price !== null && price > 0 ? price : null,
    marketCap: pickNumber(record, ['market_cap']),
    volume24h: pickNumber(record, ['volume_24h', 'volume24h']) ?? 0,
  };
}

function toAssetQuote(record: JsonRecord): AssetQuote | null {
  const asset = toAsset(record);
  if (asset === null) {
    return null;
  }
  const sources = [record, preferredQuote(record, ['symbol'])].filter(isRecord);
  return {
    asset,
    price: firstNumber(sources, ['average_tokenized_price', 'price']),
    marketCap: firstNumber(sources, ['tokenized_market_cap', 'market_cap']),
    volume24h: firstNumber(sources, ['tokenized_volume_24h', 'volume_24h']),
    lastUpdated:
      sources.map((source) => pickTimestamp(source, UPDATED_KEYS)).find(isPresent) ?? null,
    tokens: pickRecords(record, ['tokens']).map(toTokenQuote).filter(isPresent),
  };
}

export function normalizeAssetQuotes(payload: unknown): AssetQuote[] {
  return dataRows(payload, ASSET_COLLECTION_KEYS).map(toAssetQuote).filter(isPresent);
}

function splitPairName(pairName: string): { base: string; quote: string } {
  const [base = '', quote = ''] = pairName.split('/');
  return { base, quote };
}

function toMarketPair(record: JsonRecord, assetId: number): MarketPair | null {
  const id = pickNumber(record, PAIR_ID_KEYS);
  if (id === null) {
    return null;
  }
  const pair = pickString(record, ['market_pair', 'pair']) ?? '';
  const fromName = splitPairName(pair);
  return {
    id,
    assetId,
    exchange:
      nestedString(record, 'exchange', ['name', 'slug']) ??
      pickString(record, ['exchange', 'exchange_name']) ??
      'unknown',
    pair,
    base:
      nestedString(record, 'market_pair_base', ['symbol', 'exchange_symbol']) ??
      pickString(record, ['base_currency_symbol', 'base', 'base_symbol']) ??
      fromName.base,
    quote:
      nestedString(record, 'market_pair_quote', ['symbol', 'exchange_symbol']) ??
      pickString(record, ['quote_currency_symbol', 'quote', 'quote_symbol']) ??
      fromName.quote,
    category: pickString(record, ['category', 'status', 'market_status']) ?? 'unknown',
  };
}

function toPairQuote(record: JsonRecord): Quote | null {
  const marketPairId = pickNumber(record, QUOTE_PAIR_ID_KEYS);
  if (marketPairId === null) {
    return null;
  }
  const sources = [
    preferredQuote(record, ['symbol']),
    asRecord(record['exchange_reported_quotes']),
    record,
  ].filter(isRecord);
  const priced = sources.find((source) => pickNumber(source, PRICE_KEYS) !== null);
  if (priced === undefined) {
    return null;
  }
  return {
    marketPairId,
    price: pickNumber(priced, PRICE_KEYS) ?? 0,
    volume24h: pickNumber(priced, VOLUME_KEYS) ?? 0,
    lastUpdated:
      pickTimestamp(priced, UPDATED_KEYS) ??
      sources.map((source) => pickTimestamp(source, UPDATED_KEYS)).find(isPresent) ??
      null,
  };
}

export function normalizeAssetMarkets(
  payload: unknown,
  fallbackAssetId: number | null = null,
): AssetMarkets {
  const parent = asRecord(payloadData(payload));
  const parentAssetId =
    (parent === null ? null : pickNumber(parent, ROW_ASSET_ID_KEYS)) ?? fallbackAssetId;
  const rows = dataRows(payload, PAIR_COLLECTION_KEYS);
  const pairs: MarketPair[] = [];
  const quotes: Quote[] = [];
  for (const row of rows) {
    const assetId = pickNumber(row, ROW_ASSET_ID_KEYS) ?? parentAssetId ?? 0;
    const pair = toMarketPair(row, assetId);
    if (pair === null) {
      continue;
    }
    pairs.push(pair);
    const quote = toPairQuote(row);
    if (quote !== null) {
      quotes.push(quote);
    }
  }
  return { assetId: parentAssetId, pairs, quotes, unavailableReason: null };
}

export function normalizeMarketPairs(payload: unknown): MarketPair[] {
  return normalizeAssetMarkets(payload).pairs;
}

export function normalizeQuotes(payload: unknown): Quote[] {
  return dataRows(payload, PAIR_COLLECTION_KEYS).map(toPairQuote).filter(isPresent);
}

function toHistoricalPoint(record: JsonRecord, assetId: number): HistoricalPoint | null {
  const price = pickNumber(record, HISTORY_PRICE_KEYS);
  const timestamp = pickTimestamp(record, HISTORY_TIME_KEYS);
  if (price === null || timestamp === null) {
    return null;
  }
  return {
    assetId,
    timestamp,
    price,
    volume24h: pickNumber(record, HISTORY_VOLUME_KEYS) ?? 0,
  };
}

function singleCurrencySeries(quotes: readonly JsonRecord[]): JsonRecord[] {
  const symbols = [
    ...new Set(
      quotes
        .map((quote) => pickString(quote, ['convert_symbol']))
        .filter(isPresent),
    ),
  ];
  const chosen = symbols.includes(REFERENCE_CURRENCY) ? REFERENCE_CURRENCY : symbols[0];
  if (chosen === undefined) {
    return [...quotes];
  }
  return quotes.filter((quote) => {
    const symbol = pickString(quote, ['convert_symbol']);
    return symbol === null || symbol === chosen;
  });
}

function historyContainers(payload: unknown): JsonRecord[] {
  const data = asRecord(payloadData(payload));
  const single = data !== null && Array.isArray(data['quotes']) ? [data] : [];
  return [...single, ...dataRows(payload, ASSET_COLLECTION_KEYS)];
}

export function normalizeHistorical(
  payload: unknown,
  fallbackAssetId: number | null = null,
): HistoricalPoint[] {
  const points: HistoricalPoint[] = [];
  for (const row of historyContainers(payload)) {
    const assetId = pickNumber(row, ROW_ASSET_ID_KEYS) ?? fallbackAssetId;
    if (assetId === null) {
      continue;
    }
    const series = Array.isArray(row['quotes'])
      ? singleCurrencySeries(pickRecords(row, ['quotes']))
      : [row];
    for (const entry of series) {
      const point = toHistoricalPoint(entry, assetId);
      if (point !== null) {
        points.push(point);
      }
    }
  }
  return points;
}

function toIssuer(record: JsonRecord): Issuer | null {
  const id = pickString(record, ['issuer_id', 'id']);
  if (id === null) {
    return null;
  }
  return {
    id,
    name: pickString(record, ['name', 'issuer_name']) ?? `issuer-${id}`,
    website: pickString(record, ['website']),
    numTokens: pickNumber(record, ['num_tokens']),
  };
}

export function normalizeIssuers(payload: unknown): Issuer[] {
  return dataRows(payload, ISSUER_COLLECTION_KEYS).map(toIssuer).filter(isPresent);
}

export function normalizeIssuer(payload: unknown): Issuer | null {
  const data = asRecord(payloadData(payload));
  return data === null ? null : toIssuer(data);
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toOhlcvCandle(row: unknown): OhlcvCandle | null {
  if (!Array.isArray(row) || row.length < 10) {
    return null;
  }
  const [open, high, low, close, volume, marketCap, openTime, highTime, lowTime, closeTime] =
    row as unknown[];
  if (typeof close !== 'number' || !Number.isFinite(close) || typeof closeTime !== 'string') {
    return null;
  }
  return {
    open: numberOrNull(open),
    high: numberOrNull(high),
    low: numberOrNull(low),
    close,
    volume: numberOrNull(volume),
    marketCap: numberOrNull(marketCap),
    openTime: typeof openTime === 'string' ? openTime : null,
    highTime: typeof highTime === 'string' ? highTime : null,
    lowTime: typeof lowTime === 'string' ? lowTime : null,
    closeTime,
  };
}

export function normalizeOhlcvCandles(payload: unknown): OhlcvCandle[] {
  const data = payloadData(payload);
  if (!Array.isArray(data)) {
    return [];
  }
  return data.map(toOhlcvCandle).filter(isPresent);
}
