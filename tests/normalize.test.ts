import { describe, expect, it } from 'vitest';
import {
  apiErrorCode,
  normalizeAssetMarkets,
  normalizeAssetQuotes,
  normalizeAssets,
  normalizeHistorical,
  normalizeIssuer,
  normalizeIssuers,
  normalizeMarketPairs,
  normalizeQuotes,
  normalizeTimestamp,
  payloadCreditCount,
  payloadPage,
} from '../src/normalize.js';

const okStatus = {
  timestamp: '2026-11-25T12:00:00.000Z',
  error_code: 0,
  error_message: '',
  elapsed: 3,
  credit_count: 1,
};

describe('normalizeAssets', () => {
  it('maps the documented rwa_assets rows of assets/list, map and info', () => {
    const payload = {
      status: okStatus,
      data: {
        rwa_assets: [
          {
            name: 'Synthetic Treasury',
            symbol: 'STBL',
            slug: 'synthetic-treasury',
            rwa_id: 7,
            asset_type: 'government_security',
            rwa_rank: 3,
            has_tokens: true,
          },
        ],
        total_size: 1,
        has_more: false,
      },
    };
    const [asset] = normalizeAssets(payload);
    expect(asset).toEqual({
      id: 7,
      name: 'Synthetic Treasury',
      symbol: 'STBL',
      slug: 'synthetic-treasury',
      type: 'government_security',
      rank: 3,
      hasTokens: true,
    });
    expect(payloadPage(payload)).toEqual({ totalSize: 1, hasMore: false });
  });

  it('still reads a flat data array with legacy key spellings', () => {
    const assets = normalizeAssets({
      data: [{ id: 1, name: 'Legacy', ticker: 'LGC', type: 'Treasury' }],
    });
    expect(assets[0]?.id).toBe(1);
    expect(assets[0]?.symbol).toBe('LGC');
    expect(assets[0]?.type).toBe('Treasury');
  });

  it('skips rows without an id', () => {
    const assets = normalizeAssets({ data: { rwa_assets: [{ name: 'no id' }, { rwa_id: 5 }] } });
    expect(assets).toHaveLength(1);
    expect(assets[0]?.id).toBe(5);
  });

  it('tolerates an unexpected payload shape', () => {
    expect(normalizeAssets(null)).toEqual([]);
    expect(normalizeAssets({ data: { not: 'an array' } })).toEqual([]);
  });
});

describe('normalizeAssetQuotes', () => {
  it('reads the tokenized price, market cap, volume and last update of quotes/latest', () => {
    const [quote] = normalizeAssetQuotes({
      status: okStatus,
      data: {
        rwa_assets: [
          {
            name: 'Synthetic Gold',
            symbol: 'SGLD',
            slug: 'synthetic-gold',
            rwa_id: 2,
            asset_type: 'commodity',
            average_tokenized_price: 51.04,
            tokenized_market_cap: 20_416_000,
            tokenized_volume_24h: 1_000_000,
            last_updated: '2026-11-25T11:55:00.000Z',
            tokens: [],
            tradfi_markets: [],
          },
        ],
      },
    });
    expect(quote?.asset.id).toBe(2);
    expect(quote?.price).toBe(51.04);
    expect(quote?.marketCap).toBe(20_416_000);
    expect(quote?.volume24h).toBe(1_000_000);
    expect(quote?.lastUpdated).toBe('2026-11-25T11:55:00.000Z');
  });

  it('reads the tokenized versions of an asset from tokens[]', () => {
    const [quote] = normalizeAssetQuotes({
      data: {
        rwa_assets: [
          {
            rwa_id: 1,
            tokens: [
              {
                symbol: 'TKa',
                name: 'Token A',
                price: 3557.7,
                crypto_id: 4705,
                issuer_id: '68904c24abae9b5b9fb35815',
                issuer_name: 'Issuer A',
                market_cap: 1_591_312_547,
                volume_24h: 112_757_925,
              },
              {
                symbol: 'TKd',
                name: 'Token D',
                price: null,
                crypto_id: 28624,
                issuer_id: '688c6172abae9b5b9fb30359',
                issuer_name: 'Issuer D',
                market_cap: null,
                volume_24h: null,
              },
              { symbol: 'no-id', price: 1 },
            ],
          },
        ],
      },
    });
    expect(quote?.tokens).toEqual([
      {
        cryptoId: 4705,
        symbol: 'TKa',
        name: 'Token A',
        issuerId: '68904c24abae9b5b9fb35815',
        issuerName: 'Issuer A',
        price: 3557.7,
        marketCap: 1_591_312_547,
        volume24h: 112_757_925,
      },
      {
        cryptoId: 28624,
        symbol: 'TKd',
        name: 'Token D',
        issuerId: '688c6172abae9b5b9fb30359',
        issuerName: 'Issuer D',
        price: null,
        marketCap: null,
        volume24h: 0,
      },
    ]);
  });

  it('falls back to the USD entry of quotes[] when top-level fields are absent', () => {
    const [quote] = normalizeAssetQuotes({
      data: {
        rwa_assets: [
          {
            rwa_id: 2,
            quotes: [
              { symbol: 'EUR', average_tokenized_price: 47 },
              {
                symbol: 'USD',
                average_tokenized_price: 51,
                tokenized_volume_24h: 9,
                last_updated: '2026-11-25T11:00:00.000Z',
              },
            ],
          },
        ],
      },
    });
    expect(quote?.price).toBe(51);
    expect(quote?.volume24h).toBe(9);
    expect(quote?.lastUpdated).toBe('2026-11-25T11:00:00.000Z');
  });
});

describe('normalizeAssetMarkets', () => {
  const marketPairsPayload = {
    status: okStatus,
    data: {
      rwa_id: 1,
      name: 'Synthetic Treasury',
      symbol: 'STBL',
      num_market_pairs: 2,
      market_pairs: [
        {
          exchange: { exchange_id: 1, name: 'Venue A', slug: 'venue-a' },
          market_id: 101,
          market_pair: 'STBL/USDT',
          category: 'spot',
          market_pair_base: { symbol: 'STBL' },
          market_pair_quote: { symbol: 'USDT' },
          exchange_reported_quotes: {
            price: 100.5,
            volume_24h_base: 10,
            volume_24h_quote: 1005,
            last_updated: '2026-11-25T11:00:00.000Z',
          },
          quotes: [
            {
              symbol: 'USD',
              price: 100.02,
              volume_24h: 5_000_000,
              last_updated: '2026-11-25T12:00:00.000Z',
            },
          ],
        },
        {
          exchange: { name: 'Venue B' },
          market_id: 102,
          market_pair: 'STBL/USD',
          exchange_reported_quotes: {
            price: 99.98,
            volume_24h_quote: 1_200_000,
            last_updated: '2026-11-25T11:58:00.000Z',
          },
        },
      ],
      total_size: 2,
      has_more: false,
    },
  };

  it('reads pairs from data.market_pairs and the asset id from data.rwa_id', () => {
    const markets = normalizeAssetMarkets(marketPairsPayload);
    expect(markets.assetId).toBe(1);
    expect(markets.pairs).toEqual([
      {
        id: 101,
        assetId: 1,
        exchange: 'Venue A',
        pair: 'STBL/USDT',
        base: 'STBL',
        quote: 'USDT',
        category: 'spot',
      },
      {
        id: 102,
        assetId: 1,
        exchange: 'Venue B',
        pair: 'STBL/USD',
        base: 'STBL',
        quote: 'USD',
        category: 'unknown',
      },
    ]);
  });

  it('prefers the USD converted quote and falls back to exchange_reported_quotes', () => {
    const { quotes } = normalizeAssetMarkets(marketPairsPayload);
    expect(quotes).toEqual([
      {
        marketPairId: 101,
        price: 100.02,
        volume24h: 5_000_000,
        lastUpdated: '2026-11-25T12:00:00.000Z',
      },
      {
        marketPairId: 102,
        price: 99.98,
        volume24h: 1_200_000,
        lastUpdated: '2026-11-25T11:58:00.000Z',
      },
    ]);
  });

  it('uses the requested rwa_id when the payload does not name the asset', () => {
    const markets = normalizeAssetMarkets(
      { data: { market_pairs: [{ market_id: 5, quotes: [{ price: 1 }] }] } },
      42,
    );
    expect(markets.pairs[0]?.assetId).toBe(42);
  });

  it('still reads a flat legacy pair list', () => {
    const pairs = normalizeMarketPairs({
      data: [
        {
          id: 101,
          asset_id: 1,
          exchange: 'Venue A',
          base_currency_symbol: 'STBL',
          quote_currency_symbol: 'USD',
          status: 'active',
        },
      ],
    });
    expect(pairs[0]).toMatchObject({ id: 101, assetId: 1, exchange: 'Venue A', base: 'STBL' });
  });
});

describe('normalizeQuotes', () => {
  it('accepts several spellings of the market pair key', () => {
    const quotes = normalizeQuotes({
      data: [
        { market_pair_id: 10, price: 100, volume_24h: 5 },
        { marketPairId: 11, price: 101, volume24h: 6 },
        { pair_id: 12, price: 102, volume: 7 },
      ],
    });
    expect(quotes.map((quote) => quote.marketPairId)).toEqual([10, 11, 12]);
    expect(quotes.map((quote) => quote.volume24h)).toEqual([5, 6, 7]);
  });

  it('drops quotes without a price', () => {
    expect(normalizeQuotes({ data: [{ market_pair_id: 10 }] })).toHaveLength(0);
  });

  it('converts a unix timestamp to ISO', () => {
    const quotes = normalizeQuotes({
      data: [{ market_pair_id: 10, price: 100, time_last_update: 1764072000 }],
    });
    expect(quotes[0]?.lastUpdated).toBe('2025-11-25T12:00:00.000Z');
  });
});

describe('normalizeHistorical', () => {
  it('flattens data.rwa_assets[].quotes[] into an asset-level series', () => {
    const points = normalizeHistorical({
      status: okStatus,
      data: {
        rwa_assets: [
          {
            rwa_id: 3,
            name: 'Synthetic Real Estate',
            quotes: [
              {
                timestamp: '2026-11-24T00:00:00.000Z',
                convert_id: 2781,
                convert_symbol: 'USD',
                average_tokenized_price: 25.3,
                tokenized_market_cap: 100,
                tokenized_volume_24h: 10,
              },
              {
                timestamp: '2026-11-25T00:00:00.000Z',
                convert_id: 2781,
                convert_symbol: 'USD',
                average_tokenized_price: 25,
                tokenized_market_cap: 99,
                tokenized_volume_24h: 11,
              },
            ],
          },
        ],
      },
    });
    expect(points).toEqual([
      { assetId: 3, timestamp: '2026-11-24T00:00:00.000Z', price: 25.3, volume24h: 10 },
      { assetId: 3, timestamp: '2026-11-25T00:00:00.000Z', price: 25, volume24h: 11 },
    ]);
  });

  it('keeps one currency when several convert options are present', () => {
    const points = normalizeHistorical({
      data: {
        rwa_assets: [
          {
            rwa_id: 1,
            quotes: [
              { timestamp: '2026-11-24', convert_symbol: 'EUR', average_tokenized_price: 92 },
              { timestamp: '2026-11-24', convert_symbol: 'USD', average_tokenized_price: 100 },
            ],
          },
        ],
      },
    });
    expect(points.map((point) => point.price)).toEqual([100]);
  });

  it('reads a flat legacy series using the requested asset id', () => {
    const points = normalizeHistorical(
      { data: [{ market_pair_id: 10, time_start: '2026-11-20', price: 100, volume: 5 }] },
      9,
    );
    expect(points).toEqual([
      { assetId: 9, timestamp: '2026-11-20T00:00:00.000Z', price: 100, volume24h: 5 },
    ]);
  });

  it('skips a flat series when no asset id is known', () => {
    expect(
      normalizeHistorical({ data: [{ time_start: '2026-11-20', price: 100 }] }),
    ).toEqual([]);
  });
});

describe('normalizeIssuers', () => {
  it('reads data.issuers[] with string issuer ids', () => {
    const issuers = normalizeIssuers({
      data: {
        issuers: [
          {
            name: 'Synthetic Issuer',
            website: null,
            logo: null,
            issuer_id: '00000000000000000000a001',
            num_tokens: 2,
          },
        ],
        total_size: 1,
        has_more: false,
      },
    });
    expect(issuers).toEqual([
      { id: '00000000000000000000a001', name: 'Synthetic Issuer', website: null, numTokens: 2 },
    ]);
  });

  it('reads a single issuer object', () => {
    const issuer = normalizeIssuer({
      data: { name: 'One', issuer_id: '00000000000000000000a002', num_tokens: 1, tokens: [] },
    });
    expect(issuer?.id).toBe('00000000000000000000a002');
  });
});

describe('status envelope', () => {
  it('treats numeric and string error codes other than zero as errors', () => {
    expect(apiErrorCode({ status: { error_code: 0 } })).toBeNull();
    expect(apiErrorCode({ status: { error_code: '0' } })).toBeNull();
    expect(apiErrorCode({ status: { error_code: 1002 } })).toBe('1002');
    expect(apiErrorCode({ status: { error_code: '4001' } })).toBe('4001');
    expect(apiErrorCode({ data: [] })).toBeNull();
  });

  it('reads the credit count', () => {
    expect(payloadCreditCount({ status: okStatus })).toBe(1);
    expect(payloadCreditCount({})).toBeNull();
  });
});

describe('normalizeTimestamp', () => {
  it('returns null for unusable values', () => {
    expect(normalizeTimestamp(null)).toBeNull();
    expect(normalizeTimestamp(0)).toBeNull();
    expect(normalizeTimestamp('not a date')).toBeNull();
  });

  it('passes through a valid ISO string', () => {
    expect(normalizeTimestamp('2026-11-25T12:00:00.000Z')).toBe('2026-11-25T12:00:00.000Z');
  });

  it('reads a numeric string as unix seconds', () => {
    expect(normalizeTimestamp('1764072000')).toBe('2025-11-25T12:00:00.000Z');
  });
});
