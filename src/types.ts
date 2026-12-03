export type IsoTimestamp = string;

export interface RwaAsset {
  id: number;
  name: string;
  symbol: string;
  slug: string;
  type: string;
  rank: number | null;
  hasTokens: boolean | null;
}

export interface TokenQuote {
  cryptoId: number;
  symbol: string;
  name: string;
  issuerId: string | null;
  issuerName: string;
  price: number | null;
  marketCap: number | null;
  volume24h: number;
}

export interface AssetQuote {
  asset: RwaAsset;
  price: number | null;
  marketCap: number | null;
  volume24h: number | null;
  lastUpdated: IsoTimestamp | null;
  tokens: TokenQuote[];
}

export type MarketBasis = 'market_pairs' | 'tokens';

export interface MarketPair {
  id: number;
  assetId: number;
  exchange: string;
  pair: string;
  base: string;
  quote: string;
  category: string;
}

export interface Quote {
  marketPairId: number;
  price: number;
  volume24h: number;
  lastUpdated: IsoTimestamp | null;
}

export interface AssetMarkets {
  assetId: number | null;
  pairs: MarketPair[];
  quotes: Quote[];
  unavailableReason: string | null;
}

export interface HistoricalPoint {
  assetId: number;
  timestamp: IsoTimestamp;
  price: number;
  volume24h: number;
}

export interface Issuer {
  id: string;
  name: string;
  website: string | null;
  numTokens: number | null;
}

export interface PageInfo {
  totalSize: number | null;
  hasMore: boolean | null;
}

export interface ExcludedPrice {
  marketPairId: number;
  venue: string;
  label: string;
  price: number;
  ratioToReference: number;
}

export interface DispersionMetrics {
  pairs: number;
  referencePrice: number;
  excluded: ExcludedPrice[];
  min: number;
  max: number;
  mean: number;
  stdev: number;
  coefficientOfVariation: number;
  spreadPct: number;
}

export interface ConcentrationMetrics {
  hhi: number;
  topShare: number;
  effectivePairs: number;
}

export interface FreshnessMetrics {
  lastUpdated: IsoTimestamp | null;
  ageSeconds: number | null;
  stale: boolean;
}

export interface VolatilityMetrics {
  observations: number;
  stdevLogReturn: number;
  annualizedPct: number;
  maxDrawdownPct: number;
}

export interface LensComponents {
  dispersion: number;
  concentration: number;
  freshness: number;
  volatility: number;
  liquidity: number;
}

export interface AssetLens {
  assetId: number;
  assetName: string;
  symbol: string;
  type: string;
  basis: MarketBasis;
  marketPairsUnavailable: string | null;
  unpriced: string[];
  dispersion: DispersionMetrics;
  concentration: ConcentrationMetrics;
  freshness: FreshnessMetrics;
  volatility: VolatilityMetrics;
  components: LensComponents;
  riskScore: number;
  flags: string[];
}

export interface MetricReceipt {
  metric: string;
  endpoint: string;
  request: Record<string, string | number | boolean | undefined>;
  fetchedAt: IsoTimestamp;
  inputs: Record<string, unknown>;
  formula: string;
  result: number | string | null;
  units: string;
}

export interface SourceRef {
  endpoint: string;
  params: Record<string, string | number | undefined>;
  fetchedAt: IsoTimestamp;
}

export interface Provenance {
  quote: SourceRef;
  pairs: SourceRef;
  history: SourceRef;
}

export interface LensBundle {
  lens: AssetLens;
  receipts: MetricReceipt[];
  receiptHash: string;
  sources: Provenance;
  generatedAt: IsoTimestamp;
}

export interface AssetSnapshot {
  asset: RwaAsset;
  basis: MarketBasis;
  marketPairsUnavailable: string | null;
  pairs: MarketPair[];
  quotes: Quote[];
  history: HistoricalPoint[];
}

export interface OhlcvCandle {
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volume: number | null;
  marketCap: number | null;
  openTime: IsoTimestamp | null;
  highTime: IsoTimestamp | null;
  lowTime: IsoTimestamp | null;
  closeTime: IsoTimestamp;
}

export type TokenIntegrityStatus = 'ok' | 'flagged' | 'not-enough-history';

export interface TokenIntegrityFinding {
  cryptoId: number;
  symbol: string;
  issuerName: string;
  days: number;
  deviationDays: number;
  weekdayDeviationDays: number;
  weekendDeviationDays: number;
  maxDeviationPct: number;
  status: TokenIntegrityStatus;
}

export interface TokenIntegrityResult {
  assetId: number;
  minHistoryDays: number;
  deviationThresholdPct: number;
  findings: TokenIntegrityFinding[];
}
