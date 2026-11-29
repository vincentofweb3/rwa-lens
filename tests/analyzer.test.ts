import { describe, expect, it } from 'vitest';
import {
  buildSnapshot,
  chooseMarkets,
  computeComponents,
  computeConcentration,
  computeDispersion,
  computeFreshness,
  computeRiskScore,
  computeVolatility,
  marketsFromTokens,
  referencePrice,
  scoreLens,
  splitByDenomination,
  type PricedQuote,
} from '../src/analyzer.js';
import type { AssetQuote, MarketPair, Quote, RwaAsset } from '../src/types.js';

function priced(...prices: number[]): PricedQuote[] {
  return prices.map((price, index) => ({ marketPairId: index + 1, price, volume24h: 1 }));
}

const asset: RwaAsset = {
  id: 1,
  name: 'Test Asset',
  symbol: 'TST',
  slug: 'test-asset',
  type: 'government_security',
  rank: 1,
  hasTokens: true,
};

function pair(id: number, assetId: number): MarketPair {
  return {
    id,
    assetId,
    exchange: `venue-${id}`,
    pair: 'TST/USD',
    base: 'TST',
    quote: 'USD',
    category: 'spot',
  };
}

describe('computeDispersion', () => {
  it('returns zeroed metrics when there are no usable prices', () => {
    const result = computeDispersion(priced());
    expect(result.pairs).toBe(0);
    expect(result.coefficientOfVariation).toBe(0);
  });

  it('measures spread relative to the mean', () => {
    const result = computeDispersion(priced(100, 101, 99));
    expect(result.pairs).toBe(3);
    expect(result.min).toBe(99);
    expect(result.max).toBe(101);
    expect(result.mean).toBeCloseTo(100, 6);
    expect(result.spreadPct).toBeCloseTo(0.02, 6);
    expect(result.coefficientOfVariation).toBeGreaterThan(0);
  });

  it('reports zero variation for identical prices', () => {
    const result = computeDispersion(priced(100, 100, 100));
    expect(result.coefficientOfVariation).toBe(0);
    expect(result.stdev).toBe(0);
  });

  it('ignores non-positive prices', () => {
    const result = computeDispersion(priced(100, 0, -3, 101));
    expect(result.pairs).toBe(2);
  });
});

describe('splitByDenomination', () => {
  const gold: PricedQuote[] = [
    { marketPairId: 1, price: 3557.74, volume24h: 112_757_925, venue: 'Paxos', label: 'PAXG' },
    { marketPairId: 2, price: 3561.36, volume24h: 194_940_801, venue: 'Tether', label: 'XAUt' },
    { marketPairId: 3, price: 114.52, volume24h: 749_379, venue: 'Comtech Gold', label: 'CGO' },
    { marketPairId: 4, price: 3538.17, volume24h: 1_889_106, venue: 'Tether', label: 'XAUT0' },
  ];

  it('uses the highest-volume quote as the reference unit', () => {
    expect(referencePrice(gold)).toBe(3561.36);
  });

  it('falls back to the median when no quote has volume', () => {
    expect(referencePrice(priced(1, 5, 3).map((quote) => ({ ...quote, volume24h: 0 })))).toBe(3);
  });

  it('excludes a price quoted in a different unit and names it', () => {
    const split = splitByDenomination(gold);
    expect(split.comparable).toEqual([3557.74, 3561.36, 3538.17]);
    expect(split.excluded).toHaveLength(1);
    expect(split.excluded[0]).toMatchObject({
      marketPairId: 3,
      venue: 'Comtech Gold',
      label: 'CGO',
      price: 114.52,
    });
    expect(split.excluded[0]?.ratioToReference).toBeCloseTo(114.52 / 3561.36, 9);
  });

  it('keeps prices inside the factor-of-two band', () => {
    expect(splitByDenomination(priced(100, 199, 51)).excluded).toEqual([]);
    expect(splitByDenomination(priced(100, 201)).excluded.map((item) => item.price)).toEqual([201]);
  });

  it('feeds only comparable prices into dispersion', () => {
    const result = computeDispersion(gold);
    expect(result.pairs).toBe(3);
    expect(result.min).toBe(3538.17);
    expect(result.referencePrice).toBe(3561.36);
    expect(result.excluded).toHaveLength(1);
  });
});

describe('computeConcentration', () => {
  it('computes the Herfindahl index of volume shares', () => {
    const result = computeConcentration([75, 25]);
    expect(result.hhi).toBeCloseTo(0.625, 6);
    expect(result.topShare).toBeCloseTo(0.75, 6);
    expect(result.effectivePairs).toBeCloseTo(1.6, 6);
  });

  it('returns zero when there is no volume', () => {
    const result = computeConcentration([0, 0]);
    expect(result.hhi).toBe(0);
    expect(result.effectivePairs).toBe(0);
  });
});

describe('computeFreshness', () => {
  const now = Date.parse('2026-11-25T12:00:00.000Z');

  it('marks a recent quote as fresh', () => {
    const result = computeFreshness('2026-11-25T11:59:30.000Z', now, 300);
    expect(result.ageSeconds).toBeCloseTo(30, 3);
    expect(result.stale).toBe(false);
  });

  it('marks an old quote as stale', () => {
    const result = computeFreshness('2026-11-25T10:00:00.000Z', now, 300);
    expect(result.stale).toBe(true);
  });

  it('treats a missing timestamp as stale', () => {
    const result = computeFreshness(null, now, 300);
    expect(result.ageSeconds).toBeNull();
    expect(result.stale).toBe(true);
  });
});

describe('computeVolatility', () => {
  it('returns zero volatility for a flat series', () => {
    const result = computeVolatility([
      { assetId: 1, timestamp: '2026-11-20', price: 100, volume24h: 1 },
      { assetId: 1, timestamp: '2026-11-21', price: 100, volume24h: 1 },
      { assetId: 1, timestamp: '2026-11-22', price: 100, volume24h: 1 },
    ]);
    expect(result.stdevLogReturn).toBe(0);
    expect(result.annualizedPct).toBe(0);
    expect(result.maxDrawdownPct).toBe(0);
  });

  it('detects a drawdown and a positive annualized deviation', () => {
    const result = computeVolatility([
      { assetId: 1, timestamp: '2026-11-20', price: 100, volume24h: 1 },
      { assetId: 1, timestamp: '2026-11-21', price: 110, volume24h: 1 },
      { assetId: 1, timestamp: '2026-11-22', price: 99, volume24h: 1 },
    ]);
    expect(result.annualizedPct).toBeGreaterThan(0);
    expect(result.maxDrawdownPct).toBeCloseTo(0.1, 6);
    expect(result.observations).toBe(3);
  });

  it('sorts points by timestamp before computing returns', () => {
    const unordered = [
      { assetId: 1, timestamp: '2026-11-22', price: 99, volume24h: 1 },
      { assetId: 1, timestamp: '2026-11-20', price: 100, volume24h: 1 },
      { assetId: 1, timestamp: '2026-11-21', price: 110, volume24h: 1 },
    ];
    const result = computeVolatility(unordered);
    expect(result.maxDrawdownPct).toBeCloseTo(0.1, 6);
  });
});

describe('computeComponents', () => {
  const dispersion = computeDispersion(priced(100));
  const concentration = computeConcentration([1]);
  const freshness = computeFreshness('2026-11-25T12:00:00.000Z', Date.parse('2026-11-25T12:00:00.000Z'), 300);
  const volatility = computeVolatility([]);

  it('raises the liquidity component as volume thins out', () => {
    const thin = computeComponents(dispersion, concentration, freshness, volatility, 10_000);
    const deep = computeComponents(dispersion, concentration, freshness, volatility, 5_000_000);
    expect(thin.liquidity).toBeCloseTo(0.99, 6);
    expect(deep.liquidity).toBe(0);
    expect(thin.liquidity).toBeGreaterThan(deep.liquidity);
  });

  it('treats no volume at all as the maximum liquidity risk', () => {
    const none = computeComponents(dispersion, concentration, freshness, volatility, 0);
    expect(none.liquidity).toBe(1);
  });
});

describe('token basis', () => {
  const quote: AssetQuote = {
    asset,
    price: 100,
    marketCap: null,
    volume24h: 300,
    lastUpdated: '2026-11-25T11:59:00.000Z',
    tokens: [
      {
        cryptoId: 11,
        symbol: 'TSTa',
        name: 'Token A',
        issuerId: 'a',
        issuerName: 'Issuer A',
        price: 100,
        marketCap: null,
        volume24h: 200,
      },
      {
        cryptoId: 12,
        symbol: 'TSTb',
        name: 'Token B',
        issuerId: 'b',
        issuerName: 'Issuer B',
        price: 101,
        marketCap: null,
        volume24h: 100,
      },
    ],
  };

  it('turns tokenized versions into comparable quotes with the asset timestamp', () => {
    const markets = marketsFromTokens(quote);
    expect(markets.pairs.map((item) => [item.id, item.exchange, item.pair])).toEqual([
      [11, 'Issuer A', 'TSTa'],
      [12, 'Issuer B', 'TSTb'],
    ]);
    expect(markets.quotes.map((item) => item.lastUpdated)).toEqual([
      '2026-11-25T11:59:00.000Z',
      '2026-11-25T11:59:00.000Z',
    ]);
  });

  it('prefers market pairs and falls back to tokens only when there are none', () => {
    const withPairs = {
      assetId: 1,
      pairs: [pair(1, 1)],
      quotes: [],
      unavailableReason: null,
    };
    const empty = { assetId: 1, pairs: [], quotes: [], unavailableReason: 'HTTP 403' };
    expect(chooseMarkets(withPairs, quote).basis).toBe('market_pairs');
    expect(chooseMarkets(empty, quote).basis).toBe('tokens');
    expect(chooseMarkets(empty, null).basis).toBe('market_pairs');
    expect(chooseMarkets(empty, { ...quote, tokens: [] }).basis).toBe('market_pairs');
  });

  it('keeps a token without a price as a pair, without a quote, and names it', () => {
    const withUnpriced: AssetQuote = {
      ...quote,
      tokens: [
        ...quote.tokens,
        {
          cryptoId: 13,
          symbol: 'TST.D',
          name: 'Token D',
          issuerId: 'd',
          issuerName: 'Issuer D',
          price: null,
          marketCap: null,
          volume24h: 0,
        },
      ],
    };
    const markets = marketsFromTokens(withUnpriced);
    expect(markets.pairs).toHaveLength(3);
    expect(markets.quotes).toHaveLength(2);
    const lens = scoreLens(buildSnapshot(asset, markets, [], 'tokens', null), {
      now: Date.parse('2026-11-25T12:00:00.000Z'),
      staleAfterSeconds: 300,
    });
    expect(lens.unpriced).toEqual(['TST.D (Issuer D)']);
    expect(lens.dispersion.pairs).toBe(2);
  });

  it('names the basis and the failure on the lens and flags a single token', () => {
    const markets = marketsFromTokens({ ...quote, tokens: quote.tokens.slice(0, 1) });
    const snapshot = buildSnapshot(asset, markets, [], 'tokens', 'HTTP 403 error_code 1006');
    const lens = scoreLens(snapshot, {
      now: Date.parse('2026-11-25T12:00:00.000Z'),
      staleAfterSeconds: 300,
    });
    expect(lens.basis).toBe('tokens');
    expect(lens.marketPairsUnavailable).toBe('HTTP 403 error_code 1006');
    expect(lens.flags).toContain('single-token');
    expect(lens.flags).not.toContain('single-market-pair');
  });
});

describe('buildSnapshot', () => {
  it('keeps only the pairs, quotes and history of the requested asset', () => {
    const snapshot = buildSnapshot(
      asset,
      {
        assetId: 1,
        pairs: [pair(1, 1), pair(2, 2)],
        quotes: [
          { marketPairId: 1, price: 100, volume24h: 1, lastUpdated: null },
          { marketPairId: 2, price: 50, volume24h: 1, lastUpdated: null },
        ],
        unavailableReason: null,
      },
      [
        { assetId: 1, timestamp: '2026-11-20', price: 100, volume24h: 1 },
        { assetId: 2, timestamp: '2026-11-20', price: 50, volume24h: 1 },
      ],
    );
    expect(snapshot.pairs.map((item) => item.id)).toEqual([1]);
    expect(snapshot.quotes.map((item) => item.marketPairId)).toEqual([1]);
    expect(snapshot.history.map((item) => item.assetId)).toEqual([1]);
  });
});

describe('computeRiskScore', () => {
  it('increases when components increase', () => {
    const low = computeRiskScore({
      dispersion: 0.1,
      concentration: 0.1,
      freshness: 0.1,
      volatility: 0.1,
      liquidity: 0.1,
    });
    const high = computeRiskScore({
      dispersion: 0.9,
      concentration: 0.9,
      freshness: 0.9,
      volatility: 0.9,
      liquidity: 0.9,
    });
    expect(high).toBeGreaterThan(low);
    expect(high).toBeCloseTo(90, 6);
  });
});

describe('scoreLens', () => {
  const now = Date.parse('2026-11-25T12:00:00.000Z');

  it('flags a single market pair and a stale quote', () => {
    const pairs = [pair(1, 1)];
    const quotes: Quote[] = [
      {
        marketPairId: 1,
        price: 25,
        volume24h: 10_000,
        lastUpdated: '2026-11-18T12:00:00.000Z',
      },
    ];
    const snapshot = buildSnapshot(
      asset,
      { assetId: 1, pairs, quotes, unavailableReason: null },
      [],
    );
    const lens = scoreLens(snapshot, { now, staleAfterSeconds: 300 });
    expect(lens.flags).toContain('single-market-pair');
    expect(lens.flags).toContain('stale-quote');
    expect(lens.flags).toContain('thin-volume');
    expect(lens.riskScore).toBeGreaterThan(0);
  });

  it('flags concentrated volume and wide dispersion', () => {
    const pairs = [pair(1, 1), pair(2, 1)];
    const quotes: Quote[] = [
      {
        marketPairId: 1,
        price: 100,
        volume24h: 5_000_000,
        lastUpdated: '2026-11-25T11:59:00.000Z',
      },
      {
        marketPairId: 2,
        price: 130,
        volume24h: 10_000,
        lastUpdated: '2026-11-25T11:59:00.000Z',
      },
    ];
    const snapshot = buildSnapshot(
      asset,
      { assetId: 1, pairs, quotes, unavailableReason: null },
      [],
    );
    const lens = scoreLens(snapshot, { now, staleAfterSeconds: 300 });
    expect(lens.flags).toContain('wide-price-dispersion');
    expect(lens.flags).toContain('concentrated-volume');
  });

  it('flags mixed denominations when a price is excluded', () => {
    const quotes: Quote[] = [
      { marketPairId: 1, price: 3500, volume24h: 1_000_000, lastUpdated: '2026-11-25T11:59:00.000Z' },
      { marketPairId: 2, price: 112.5, volume24h: 1_000, lastUpdated: '2026-11-25T11:59:00.000Z' },
    ];
    const snapshot = buildSnapshot(
      asset,
      { assetId: 1, pairs: [pair(1, 1), pair(2, 1)], quotes, unavailableReason: null },
      [],
    );
    const lens = scoreLens(snapshot, { now, staleAfterSeconds: 300 });
    expect(lens.flags).toContain('mixed-denominations');
    expect(lens.dispersion.coefficientOfVariation).toBe(0);
    expect(lens.dispersion.excluded[0]?.venue).toBe('venue-2');
  });
});
