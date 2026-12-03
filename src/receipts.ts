import { createHash } from 'node:crypto';
import { labelledQuotes, type RiskWeights } from './analyzer.js';
import { CRYPTO_ENDPOINTS } from './cmc-client.js';
import { TOKEN_INTEGRITY_FORMULA } from './token-integrity.js';
import type {
  AssetLens,
  AssetSnapshot,
  LensBundle,
  MetricReceipt,
  Provenance,
  TokenIntegrityResult,
} from './types.js';

export const METRIC_FORMULAS = {
  price_dispersion:
    'reference = price of the highest-volume quote; prices = quotes within [reference / 2, reference * 2]; coefficient_of_variation = population_stdev(prices) / mean(prices); spread_pct = (max - min) / mean',
  volume_concentration: 'hhi = sum((volume_i / total_volume) ^ 2)',
  quote_freshness:
    'age_seconds = now - max(last_updated); stale when age_seconds > threshold',
  historical_volatility:
    'stdev_log_return over consecutive average_tokenized_price values; annualized = stdev * sqrt(365)',
  composite_risk:
    'risk = 100 * sum(weight_i * component_i) / sum(weight_i), components clamped to [0,1]; liquidity = 1 - min(1, total_volume_24h / 1000000)',
} as const;

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(',')}}`;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export interface ReceiptEvaluation {
  evaluatedAt: string;
  staleAfterSeconds: number;
  weights: RiskWeights;
}

export function buildReceipts(
  lens: AssetLens,
  snapshot: AssetSnapshot,
  provenance: Provenance,
  evaluation: ReceiptEvaluation,
): MetricReceipt[] {
  const marketSource = snapshot.basis === 'tokens' ? provenance.quote : provenance.pairs;
  const excludedIds = new Set(lens.dispersion.excluded.map((item) => item.marketPairId));
  const prices = snapshot.quotes
    .filter((quote) => !excludedIds.has(quote.marketPairId))
    .map((quote) => quote.price);
  const volumes = snapshot.quotes.map((quote) => quote.volume24h);
  const totalVolume = volumes.reduce((sum, volume) => sum + volume, 0);

  const receipts: MetricReceipt[] = [
    {
      metric: 'price_dispersion',
      endpoint: marketSource.endpoint,
      request: marketSource.params,
      fetchedAt: marketSource.fetchedAt,
      inputs: {
        referencePrice: lens.dispersion.referencePrice,
        prices,
        excluded: lens.dispersion.excluded,
        unpriced: lens.unpriced,
        basis: snapshot.basis,
        marketPairsUnavailable: snapshot.marketPairsUnavailable,
        quotes: labelledQuotes(snapshot),
      },
      formula: METRIC_FORMULAS.price_dispersion,
      result: lens.dispersion.coefficientOfVariation,
      units: 'ratio',
    },
    {
      metric: 'volume_concentration',
      endpoint: marketSource.endpoint,
      request: marketSource.params,
      fetchedAt: marketSource.fetchedAt,
      inputs: { volumes, totalVolume },
      formula: METRIC_FORMULAS.volume_concentration,
      result: lens.concentration.hhi,
      units: 'ratio',
    },
    {
      metric: 'quote_freshness',
      endpoint: marketSource.endpoint,
      request: marketSource.params,
      fetchedAt: marketSource.fetchedAt,
      inputs: {
        lastUpdated: lens.freshness.lastUpdated,
        now: evaluation.evaluatedAt,
        staleAfterSeconds: evaluation.staleAfterSeconds,
      },
      formula: METRIC_FORMULAS.quote_freshness,
      result: lens.freshness.ageSeconds,
      units: 'seconds',
    },
    {
      metric: 'historical_volatility',
      endpoint: provenance.history.endpoint,
      request: provenance.history.params,
      fetchedAt: provenance.history.fetchedAt,
      inputs: {
        observations: lens.volatility.observations,
        maxDrawdownPct: lens.volatility.maxDrawdownPct,
      },
      formula: METRIC_FORMULAS.historical_volatility,
      result: lens.volatility.annualizedPct,
      units: 'ratio',
    },
    {
      metric: 'composite_risk',
      endpoint: 'derived',
      request: {},
      fetchedAt: evaluation.evaluatedAt,
      inputs: {
        dispersion: lens.components.dispersion,
        concentration: lens.components.concentration,
        freshness: lens.components.freshness,
        volatility: lens.components.volatility,
        liquidity: lens.components.liquidity,
        totalVolume24h: totalVolume,
        weights: evaluation.weights,
      },
      formula: METRIC_FORMULAS.composite_risk,
      result: lens.riskScore,
      units: 'score_0_100',
    },
  ];

  return receipts;
}

export function buildTokenIntegrityReceipt(
  result: TokenIntegrityResult,
  evaluatedAt: string,
  days: number,
): MetricReceipt {
  const flagged = result.findings.filter((finding) => finding.status === 'flagged').length;
  return {
    metric: 'per_token_integrity',
    endpoint: CRYPTO_ENDPOINTS.ohlcvHistorical,
    request: { id: 'one request per priced token', interval: '1d', count: days },
    fetchedAt: evaluatedAt,
    inputs: {
      minHistoryDays: result.minHistoryDays,
      deviationThresholdPct: result.deviationThresholdPct,
      days,
      findings: result.findings,
    },
    formula: TOKEN_INTEGRITY_FORMULA,
    result: flagged,
    units: 'tokens_flagged',
  };
}

export function buildBundle(
  lens: AssetLens,
  receipts: MetricReceipt[],
  sources: Provenance,
  generatedAt: string,
): LensBundle {
  return {
    lens,
    receipts,
    receiptHash: sha256Hex(canonicalJson(receipts)),
    sources,
    generatedAt,
  };
}
