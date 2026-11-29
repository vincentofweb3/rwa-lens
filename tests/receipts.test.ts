import { describe, expect, it } from 'vitest';
import {
  buildBundle,
  buildReceipts,
  canonicalJson,
  sha256Hex,
  type ReceiptEvaluation,
} from '../src/receipts.js';
import type { Provenance } from '../src/types.js';
import { DEFAULT_RISK_WEIGHTS, buildSnapshot, scoreLens } from '../src/analyzer.js';
import type { MarketPair, Quote, RwaAsset } from '../src/types.js';

const asset: RwaAsset = {
  id: 1,
  name: 'Test Asset',
  symbol: 'TST',
  slug: 'test-asset',
  type: 'government_security',
  rank: 1,
  hasTokens: true,
};

const pairs: MarketPair[] = [
  {
    id: 10,
    assetId: 1,
    exchange: 'venue-a',
    pair: 'TST/USD',
    base: 'TST',
    quote: 'USD',
    category: 'spot',
  },
  {
    id: 11,
    assetId: 1,
    exchange: 'venue-b',
    pair: 'TST/USD',
    base: 'TST',
    quote: 'USD',
    category: 'spot',
  },
];

const quotes: Quote[] = [
  {
    marketPairId: 10,
    price: 100,
    volume24h: 1_000_000,
    lastUpdated: '2026-11-25T11:59:00.000Z',
  },
  {
    marketPairId: 11,
    price: 101,
    volume24h: 500_000,
    lastUpdated: '2026-11-25T11:58:00.000Z',
  },
];

const provenance: Provenance = {
  quote: {
    endpoint: '/v5/real-world-assets/quotes/latest',
    params: { rwa_id: 1 },
    fetchedAt: '2026-11-25T12:00:00.000Z',
  },
  pairs: {
    endpoint: '/v5/real-world-assets/market-pairs/list',
    params: { rwa_id: 1 },
    fetchedAt: '2026-11-25T11:59:59.000Z',
  },
  history: {
    endpoint: '/v5/real-world-assets/quotes/historical',
    params: { rwa_id: 1, interval: 'daily', count: 90 },
    fetchedAt: '2026-11-25T12:00:00.000Z',
  },
};

const evaluation: ReceiptEvaluation = {
  evaluatedAt: '2026-11-25T12:00:00.000Z',
  staleAfterSeconds: 300,
  weights: DEFAULT_RISK_WEIGHTS,
};

describe('canonicalJson', () => {
  it('sorts object keys so the output is stable', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it('keeps array order', () => {
    expect(canonicalJson([2, 1])).toBe('[2,1]');
  });
});

describe('sha256Hex', () => {
  it('returns the known digest of an empty string', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});

describe('buildReceipts', () => {
  const snapshot = buildSnapshot(asset, { assetId: 1, pairs, quotes, unavailableReason: null }, []);
  const lens = scoreLens(snapshot, {
    now: Date.parse('2026-11-25T12:00:00.000Z'),
    staleAfterSeconds: 300,
  });

  it('produces one receipt per metric', () => {
    const receipts = buildReceipts(lens, snapshot, provenance, evaluation);
    expect(receipts.map((receipt) => receipt.metric)).toEqual([
      'price_dispersion',
      'volume_concentration',
      'quote_freshness',
      'historical_volatility',
      'composite_risk',
    ]);
  });

  it('records the endpoint and formula behind each metric', () => {
    const receipts = buildReceipts(lens, snapshot, provenance, evaluation);
    const dispersion = receipts.find(
      (receipt) => receipt.metric === 'price_dispersion',
    );
    expect(dispersion?.endpoint).toBe('/v5/real-world-assets/market-pairs/list');
    expect(dispersion?.request).toEqual({ rwa_id: 1 });
    expect(dispersion?.formula).toContain('coefficient_of_variation');
    expect(dispersion?.result).toBeCloseTo(lens.dispersion.coefficientOfVariation, 12);
  });

  it('hashes receipts deterministically', () => {
    const receipts = buildReceipts(lens, snapshot, provenance, evaluation);
    const first = buildBundle(lens, receipts, provenance, '2026-11-25T12:00:00.000Z');
    const second = buildBundle(lens, receipts, provenance, '2026-11-25T12:00:01.000Z');
    expect(first.receiptHash).toBe(second.receiptHash);
    expect(first.receiptHash).toHaveLength(64);
  });

  it('records the evaluation time and threshold behind freshness', () => {
    const receipts = buildReceipts(lens, snapshot, provenance, evaluation);
    const freshness = receipts.find((receipt) => receipt.metric === 'quote_freshness');
    expect(freshness?.inputs).toEqual({
      lastUpdated: '2026-11-25T11:59:00.000Z',
      now: '2026-11-25T12:00:00.000Z',
      staleAfterSeconds: 300,
    });
    expect(freshness?.result).toBe(60);
  });

  it('records the weights and total volume behind the composite score', () => {
    const receipts = buildReceipts(lens, snapshot, provenance, evaluation);
    const composite = receipts.find((receipt) => receipt.metric === 'composite_risk');
    expect(composite?.inputs['weights']).toEqual(DEFAULT_RISK_WEIGHTS);
    expect(composite?.inputs['totalVolume24h']).toBe(1_500_000);
    expect(composite?.formula).toContain('liquidity = 1 - min(1, total_volume_24h / 1000000)');
  });

  it('cites quotes/latest when the lens falls back to tokenized versions', () => {
    const tokenSnapshot = buildSnapshot(
      asset,
      { assetId: 1, pairs, quotes, unavailableReason: null },
      [],
      'tokens',
      'HTTP 403 error_code 1006',
    );
    const tokenLens = scoreLens(tokenSnapshot, {
      now: Date.parse('2026-11-25T12:00:00.000Z'),
      staleAfterSeconds: 300,
    });
    const receipts = buildReceipts(tokenLens, tokenSnapshot, provenance, evaluation);
    const dispersion = receipts.find((receipt) => receipt.metric === 'price_dispersion');
    const concentration = receipts.find((receipt) => receipt.metric === 'volume_concentration');
    expect(dispersion?.endpoint).toBe('/v5/real-world-assets/quotes/latest');
    expect(concentration?.endpoint).toBe('/v5/real-world-assets/quotes/latest');
    expect(dispersion?.inputs['basis']).toBe('tokens');
    expect(dispersion?.inputs['marketPairsUnavailable']).toBe('HTTP 403 error_code 1006');
  });
});
