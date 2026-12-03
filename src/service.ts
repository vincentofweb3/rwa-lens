import {
  DEFAULT_RISK_WEIGHTS,
  buildSnapshot,
  chooseMarkets,
  scoreLens,
  unknownAsset,
  type AnalysisOptions,
} from './analyzer.js';
import type { RwaDataSource } from './data-source.js';
import type { TokenCloseSource } from './ohlcv-source.js';
import { buildBundle, buildReceipts, buildTokenIntegrityReceipt } from './receipts.js';
import { computeTokenIntegrity, MIN_HISTORY_DAYS, DEVIATION_THRESHOLD_PCT } from './token-integrity.js';
import type {
  AssetLens,
  LensBundle,
  MetricReceipt,
  RwaAsset,
  TokenIntegrityResult,
} from './types.js';

export const DEFAULT_INTEGRITY_HISTORY_DAYS = 30;

export interface TokenIntegrityBundle {
  result: TokenIntegrityResult;
  receipt: MetricReceipt;
}

export interface MetricDescription {
  metric: string;
  meaning: string;
  formula: string;
  why: string;
}

export const METRIC_DESCRIPTIONS: MetricDescription[] = [
  {
    metric: 'price_dispersion',
    meaning:
      'How far the same asset trades across its market pairs, or across its tokenized versions when market pairs are unavailable.',
    formula:
      'population stdev of comparable prices divided by their mean; prices more than 2x away from the highest-volume quote count as a different unit and are excluded',
    why: 'A wide spread means the asset has no reliable reference price yet.',
  },
  {
    metric: 'volume_concentration',
    meaning: 'How dependent the asset is on a single venue or a single token issuer.',
    formula: 'sum of squared volume shares (Herfindahl-Hirschman index)',
    why: 'Concentrated volume means a single venue outage or wash trade moves the price.',
  },
  {
    metric: 'quote_freshness',
    meaning: 'How old the newest quote is.',
    formula:
      'now minus the newest last_updated across market pairs, or the asset last_updated from quotes/latest on the token basis',
    why: 'Stale quotes make every other metric unreliable.',
  },
  {
    metric: 'historical_volatility',
    meaning: 'How much the price moved over the observed window.',
    formula: 'stdev of log returns of the average tokenized price, annualized by sqrt(365)',
    why: 'Volatility sets the size of a position that the price signal justifies.',
  },
  {
    metric: 'composite_risk',
    meaning: 'A single comparable number for triage.',
    formula:
      '100 times the weighted mean of the clamped components; the liquidity component is 1 minus total 24h volume over 1,000,000, so thin volume raises risk',
    why: 'Lets an agent rank assets before spending time on a full review.',
  },
  {
    metric: 'per_token_integrity',
    meaning:
      'Whether a priced token quietly left the price level its peers agree on, day by day, over its recent daily closes. Experimental: not part of composite_risk, shown as its own column.',
    formula:
      `for each priced token, up to N daily closes from /v5/cryptocurrency/ohlcv/historical; peer_median = median close across tokens priced that date; a day is flagged when the deviation exceeds ${(DEVIATION_THRESHOLD_PCT * 100).toFixed(0)}%; a token with fewer than ${MIN_HISTORY_DAYS} closes is reported not-enough-history instead of scored`,
    why: 'A wrapper that drifts from its peers on specific days (for example every weekend) is a different risk than one that is simply volatile with everyone else.',
  },
];

export class RwaLensService {
  constructor(
    private readonly source: RwaDataSource,
    private readonly closeSource?: TokenCloseSource,
  ) {}

  async listAssets(): Promise<RwaAsset[]> {
    return this.source.listAssets();
  }

  async analyzeAsset(
    assetId: number,
    options: AnalysisOptions,
  ): Promise<LensBundle> {
    const [quote, markets, history] = await Promise.all([
      this.source.getAssetQuote(assetId),
      this.source.getMarkets(assetId),
      this.source.getHistory(assetId),
    ]);
    const asset = quote?.asset ?? (await this.findAsset(assetId));
    const chosen = chooseMarkets(markets, quote);
    const snapshot = buildSnapshot(
      asset,
      chosen.markets,
      history,
      chosen.basis,
      markets.unavailableReason,
    );
    const lens = scoreLens(snapshot, options);
    const sources = this.source.provenance(assetId);
    const evaluatedAt = new Date(options.now).toISOString();
    const receipts = buildReceipts(lens, snapshot, sources, {
      evaluatedAt,
      staleAfterSeconds: options.staleAfterSeconds,
      weights: options.weights ?? DEFAULT_RISK_WEIGHTS,
    });
    return buildBundle(lens, receipts, sources, evaluatedAt);
  }

  private async findAsset(assetId: number): Promise<RwaAsset> {
    const assets = await this.source.listAssets();
    return assets.find((candidate) => candidate.id === assetId) ?? unknownAsset(assetId);
  }

  async compareAssets(
    assetIds: readonly number[],
    options: AnalysisOptions,
  ): Promise<LensBundle[]> {
    const bundles: LensBundle[] = [];
    for (const assetId of assetIds) {
      bundles.push(await this.analyzeAsset(assetId, options));
    }
    return bundles;
  }

  explain(): MetricDescription[] {
    return METRIC_DESCRIPTIONS;
  }

  async tokenIntegrity(
    assetId: number,
    options: { days?: number; evaluatedAt?: string } = {},
  ): Promise<TokenIntegrityBundle | null> {
    if (this.closeSource === undefined) {
      return null;
    }
    const quote = await this.source.getAssetQuote(assetId);
    if (quote === null) {
      return null;
    }
    const priced = quote.tokens.filter(
      (token): token is typeof token & { price: number } => token.price !== null,
    );
    const days = options.days ?? DEFAULT_INTEGRITY_HISTORY_DAYS;
    const series = await Promise.all(
      priced.map(async (token) => {
        const candles = await this.closeSource?.getDailyCloses(token.cryptoId, days) ?? [];
        return {
          cryptoId: token.cryptoId,
          symbol: token.symbol,
          issuerName: token.issuerName,
          closes: candles.map((candle) => ({
            date: candle.closeTime.slice(0, 10),
            price: candle.close,
          })),
        };
      }),
    );
    const findings = computeTokenIntegrity(series, MIN_HISTORY_DAYS, DEVIATION_THRESHOLD_PCT);
    const result: TokenIntegrityResult = {
      assetId,
      minHistoryDays: MIN_HISTORY_DAYS,
      deviationThresholdPct: DEVIATION_THRESHOLD_PCT,
      findings,
    };
    const evaluatedAt = options.evaluatedAt ?? new Date().toISOString();
    return { result, receipt: buildTokenIntegrityReceipt(result, evaluatedAt, days) };
  }
}

export function summarizeLens(lens: AssetLens): string {
  const excluded = lens.dispersion.excluded.length;
  const unpriced = lens.unpriced.length;
  const lines = [
    `${lens.assetName} (${lens.symbol}) [${lens.type}]`,
    `  risk score      ${lens.riskScore.toFixed(2)} / 100`,
    `  basis           ${describeBasis(lens)}`,
    `  ${lens.basis === 'tokens' ? 'tokens ' : 'pairs  '}         ${lens.dispersion.pairs} compared${excluded > 0 ? `, ${excluded} excluded as a different unit` : ''}${unpriced > 0 ? `, ${unpriced} without a price (${lens.unpriced.join(', ')})` : ''}`,
    `  dispersion      cv=${lens.dispersion.coefficientOfVariation.toFixed(4)} spread=${(lens.dispersion.spreadPct * 100).toFixed(2)}%`,
    `  concentration   hhi=${lens.concentration.hhi.toFixed(4)} top=${(lens.concentration.topShare * 100).toFixed(2)}%`,
    `  freshness       age=${lens.freshness.ageSeconds === null ? 'unknown' : `${lens.freshness.ageSeconds.toFixed(0)}s`} stale=${lens.freshness.stale}`,
    `  volatility      annualized=${(lens.volatility.annualizedPct * 100).toFixed(2)}% maxDD=${(lens.volatility.maxDrawdownPct * 100).toFixed(2)}%`,
    `  flags           ${lens.flags.length > 0 ? lens.flags.join(', ') : 'none'}`,
  ];
  return lines.join('\n');
}

export function describeBasis(lens: AssetLens): string {
  if (lens.basis === 'market_pairs') {
    return 'market pairs';
  }
  const reason = lens.marketPairsUnavailable === null ? '' : ` (market pairs unavailable: ${lens.marketPairsUnavailable})`;
  return `tokenized versions from quotes/latest${reason}`;
}

export function summarizeReceipts(receipts: readonly MetricReceipt[]): string {
  return receipts
    .map(
      (receipt) =>
        `${receipt.metric.padEnd(22)} ${receipt.result ?? 'n/a'} ${receipt.units}`,
    )
    .join('\n');
}
