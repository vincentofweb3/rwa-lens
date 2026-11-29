import type {
  AssetLens,
  AssetMarkets,
  AssetQuote,
  AssetSnapshot,
  ConcentrationMetrics,
  DispersionMetrics,
  ExcludedPrice,
  FreshnessMetrics,
  HistoricalPoint,
  LensComponents,
  MarketBasis,
  MarketPair,
  Quote,
  RwaAsset,
  VolatilityMetrics,
} from './types.js';

export interface RiskWeights {
  dispersion: number;
  concentration: number;
  freshness: number;
  volatility: number;
  liquidity: number;
}

export const DEFAULT_RISK_WEIGHTS: RiskWeights = {
  dispersion: 0.3,
  concentration: 0.2,
  freshness: 0.15,
  volatility: 0.25,
  liquidity: 0.1,
};

export interface AnalysisOptions {
  now: number;
  staleAfterSeconds: number;
  weights?: RiskWeights;
}

export const DEFAULT_STALE_AFTER_SECONDS = 300;
export const SEVERE_COEFFICIENT_OF_VARIATION = 0.2;
export const LIQUID_DAILY_VOLUME = 1_000_000;
export const DENOMINATION_BAND = 2;

export interface PricedQuote {
  marketPairId: number;
  price: number;
  volume24h: number;
  venue?: string;
  label?: string;
}

export function unknownAsset(assetId: number): RwaAsset {
  return {
    id: assetId,
    name: `asset-${assetId}`,
    symbol: '',
    slug: '',
    type: 'unknown',
    rank: null,
    hasTokens: null,
  };
}

export function marketsFromTokens(quote: AssetQuote): AssetMarkets {
  const pairs: MarketPair[] = quote.tokens.map((token) => ({
    id: token.cryptoId,
    assetId: quote.asset.id,
    exchange: token.issuerName,
    pair: token.symbol,
    base: token.symbol,
    quote: 'USD',
    category: 'token',
  }));
  const quotes: Quote[] = quote.tokens.flatMap((token) =>
    token.price === null
      ? []
      : [
          {
            marketPairId: token.cryptoId,
            price: token.price,
            volume24h: token.volume24h,
            lastUpdated: quote.lastUpdated,
          },
        ],
  );
  return { assetId: quote.asset.id, pairs, quotes, unavailableReason: null };
}

export function chooseMarkets(
  markets: AssetMarkets,
  quote: AssetQuote | null,
): { basis: MarketBasis; markets: AssetMarkets } {
  if (markets.pairs.length > 0 || quote === null || quote.tokens.length === 0) {
    return { basis: 'market_pairs', markets };
  }
  return { basis: 'tokens', markets: marketsFromTokens(quote) };
}

export function buildSnapshot(
  asset: RwaAsset,
  markets: AssetMarkets,
  history: readonly HistoricalPoint[],
  basis: MarketBasis = 'market_pairs',
  marketPairsUnavailable: string | null = markets.unavailableReason,
): AssetSnapshot {
  const pairs = markets.pairs.filter((pair) => pair.assetId === asset.id);
  const pairIds = new Set(pairs.map((pair) => pair.id));
  const quotes = markets.quotes.filter((quote) => pairIds.has(quote.marketPairId));
  const assetHistory = history.filter((point) => point.assetId === asset.id);
  return { asset, basis, marketPairsUnavailable, pairs, quotes, history: assetHistory };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0;
  }
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function referencePrice(quotes: readonly PricedQuote[]): number {
  const usable = quotes.filter((quote) => Number.isFinite(quote.price) && quote.price > 0);
  const deepest = usable.reduce<PricedQuote | null>(
    (best, quote) => (quote.volume24h > (best?.volume24h ?? 0) ? quote : best),
    null,
  );
  return deepest?.price ?? median(usable.map((quote) => quote.price));
}

export function splitByDenomination(quotes: readonly PricedQuote[]): {
  referencePrice: number;
  comparable: number[];
  excluded: ExcludedPrice[];
} {
  const usable = quotes.filter((quote) => Number.isFinite(quote.price) && quote.price > 0);
  const reference = referencePrice(usable);
  const comparable: number[] = [];
  const excluded: ExcludedPrice[] = [];
  for (const quote of usable) {
    const ratio = reference === 0 ? 1 : quote.price / reference;
    if (ratio <= DENOMINATION_BAND && ratio >= 1 / DENOMINATION_BAND) {
      comparable.push(quote.price);
    } else {
      excluded.push({
        marketPairId: quote.marketPairId,
        venue: quote.venue ?? '',
        label: quote.label ?? '',
        price: quote.price,
        ratioToReference: ratio,
      });
    }
  }
  return { referencePrice: reference, comparable, excluded };
}

export function computeDispersion(quotes: readonly PricedQuote[]): DispersionMetrics {
  const { referencePrice: reference, comparable, excluded } = splitByDenomination(quotes);
  if (comparable.length === 0) {
    return {
      pairs: 0,
      referencePrice: reference,
      excluded,
      min: 0,
      max: 0,
      mean: 0,
      stdev: 0,
      coefficientOfVariation: 0,
      spreadPct: 0,
    };
  }
  const min = Math.min(...comparable);
  const max = Math.max(...comparable);
  const mean = comparable.reduce((total, price) => total + price, 0) / comparable.length;
  const variance =
    comparable.reduce((total, price) => total + (price - mean) ** 2, 0) / comparable.length;
  const stdev = Math.sqrt(variance);
  return {
    pairs: comparable.length,
    referencePrice: reference,
    excluded,
    min,
    max,
    mean,
    stdev,
    coefficientOfVariation: mean === 0 ? 0 : stdev / mean,
    spreadPct: mean === 0 ? 0 : (max - min) / mean,
  };
}

export function unpricedLabels(snapshot: AssetSnapshot): string[] {
  const priced = new Set(snapshot.quotes.map((quote) => quote.marketPairId));
  return snapshot.pairs
    .filter((pair) => !priced.has(pair.id))
    .map((pair) => `${pair.pair || String(pair.id)} (${pair.exchange})`);
}

export function labelledQuotes(snapshot: AssetSnapshot): PricedQuote[] {
  return snapshot.quotes.map((quote) => {
    const pair = snapshot.pairs.find((candidate) => candidate.id === quote.marketPairId);
    return {
      marketPairId: quote.marketPairId,
      price: quote.price,
      volume24h: quote.volume24h,
      venue: pair?.exchange ?? 'unknown',
      label: pair?.pair ?? '',
    };
  });
}

export function computeConcentration(volumes: readonly number[]): ConcentrationMetrics {
  const usable = volumes.filter((volume) => Number.isFinite(volume) && volume > 0);
  const total = usable.reduce((sum, volume) => sum + volume, 0);
  if (total === 0) {
    return { hhi: 0, topShare: 0, effectivePairs: 0 };
  }
  const shares = usable.map((volume) => volume / total);
  const hhi = shares.reduce((sum, share) => sum + share * share, 0);
  const topShare = Math.max(...shares);
  return {
    hhi,
    topShare,
    effectivePairs: hhi === 0 ? 0 : 1 / hhi,
  };
}

export function computeFreshness(
  lastUpdated: string | null,
  now: number,
  staleAfterSeconds: number,
): FreshnessMetrics {
  if (lastUpdated === null) {
    return { lastUpdated: null, ageSeconds: null, stale: true };
  }
  const updatedAt = Date.parse(lastUpdated);
  if (Number.isNaN(updatedAt)) {
    return { lastUpdated, ageSeconds: null, stale: true };
  }
  const ageSeconds = Math.max(0, (now - updatedAt) / 1000);
  return {
    lastUpdated,
    ageSeconds,
    stale: ageSeconds > staleAfterSeconds,
  };
}

export function computeVolatility(
  points: readonly HistoricalPoint[],
): VolatilityMetrics {
  const ordered = [...points].sort((left, right) =>
    left.timestamp.localeCompare(right.timestamp),
  );
  const prices = ordered.map((point) => point.price).filter((price) => price > 0);
  if (prices.length < 2) {
    return {
      observations: prices.length,
      stdevLogReturn: 0,
      annualizedPct: 0,
      maxDrawdownPct: 0,
    };
  }
  const returns: number[] = [];
  for (let index = 1; index < prices.length; index += 1) {
    const previous = prices[index - 1] as number;
    const current = prices[index] as number;
    returns.push(Math.log(current / previous));
  }
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length;
  const stdevLogReturn = Math.sqrt(variance);
  let peak = prices[0] as number;
  let maxDrawdown = 0;
  for (const price of prices) {
    peak = Math.max(peak, price);
    const drawdown = (peak - price) / peak;
    maxDrawdown = Math.max(maxDrawdown, drawdown);
  }
  return {
    observations: prices.length,
    stdevLogReturn,
    annualizedPct: stdevLogReturn * Math.sqrt(365),
    maxDrawdownPct: maxDrawdown,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.min(1, value);
}

export function computeComponents(
  dispersion: DispersionMetrics,
  concentration: ConcentrationMetrics,
  freshness: FreshnessMetrics,
  volatility: VolatilityMetrics,
  totalVolume: number,
): LensComponents {
  return {
    dispersion: clamp01(dispersion.coefficientOfVariation / SEVERE_COEFFICIENT_OF_VARIATION),
    concentration: clamp01(concentration.hhi),
    freshness:
      freshness.ageSeconds === null ? 1 : clamp01(freshness.ageSeconds / 300),
    volatility: clamp01(volatility.annualizedPct),
    liquidity: 1 - clamp01(totalVolume / LIQUID_DAILY_VOLUME),
  };
}

export function computeRiskScore(
  components: LensComponents,
  weights: RiskWeights = DEFAULT_RISK_WEIGHTS,
): number {
  const totalWeight =
    weights.dispersion +
    weights.concentration +
    weights.freshness +
    weights.volatility +
    weights.liquidity;
  if (totalWeight <= 0) {
    return 0;
  }
  const score =
    components.dispersion * weights.dispersion +
    components.concentration * weights.concentration +
    components.freshness * weights.freshness +
    components.volatility * weights.volatility +
    components.liquidity * weights.liquidity;
  return Math.round((score / totalWeight) * 10_000) / 100;
}

export function scoreLens(
  snapshot: AssetSnapshot,
  options: AnalysisOptions,
): AssetLens {
  const weights = options.weights ?? DEFAULT_RISK_WEIGHTS;
  const volumes = snapshot.quotes.map((quote) => quote.volume24h);
  const dispersion = computeDispersion(labelledQuotes(snapshot));
  const concentration = computeConcentration(volumes);
  const newest = snapshot.quotes
    .map((quote) => quote.lastUpdated)
    .filter((value): value is string => value !== null)
    .sort()
    .pop();
  const freshness = computeFreshness(
    newest ?? null,
    options.now,
    options.staleAfterSeconds,
  );
  const volatility = computeVolatility(snapshot.history);
  const totalVolume = volumes.reduce((sum, volume) => sum + volume, 0);
  const components = computeComponents(
    dispersion,
    concentration,
    freshness,
    volatility,
    totalVolume,
  );
  const riskScore = computeRiskScore(components, weights);
  const flags: string[] = [];
  if (snapshot.pairs.length <= 1) {
    flags.push(snapshot.basis === 'tokens' ? 'single-token' : 'single-market-pair');
  }
  if (dispersion.excluded.length > 0) {
    flags.push('mixed-denominations');
  }
  if (dispersion.coefficientOfVariation > 0.1) {
    flags.push('wide-price-dispersion');
  }
  if (concentration.hhi > 0.6) {
    flags.push('concentrated-volume');
  }
  if (freshness.stale) {
    flags.push('stale-quote');
  }
  if (volatility.annualizedPct > 0.5) {
    flags.push('high-volatility');
  }
  if (totalVolume < 100_000) {
    flags.push('thin-volume');
  }
  return {
    assetId: snapshot.asset.id,
    assetName: snapshot.asset.name,
    symbol: snapshot.asset.symbol,
    type: snapshot.asset.type,
    basis: snapshot.basis,
    marketPairsUnavailable: snapshot.marketPairsUnavailable,
    unpriced: unpricedLabels(snapshot),
    dispersion,
    concentration,
    freshness,
    volatility,
    components,
    riskScore,
    flags,
  };
}

export function snapshotVolumes(snapshot: AssetSnapshot): number {
  return snapshot.quotes.reduce((sum, quote) => sum + quote.volume24h, 0);
}
