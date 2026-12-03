import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CmcClient } from '../src/cmc-client.js';
import { FixtureDataSource, LiveDataSource } from '../src/data-source.js';
import { LiveTokenCloseSource } from '../src/ohlcv-source.js';
import { RwaLensService } from '../src/service.js';

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url));

const options = {
  now: Date.parse('2026-11-25T12:00:00.000Z'),
  staleAfterSeconds: 300,
};

describe('RwaLensService', () => {
  it('lists the assets from the fixture directory', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const assets = await service.listAssets();
    expect(assets.map((asset) => asset.id)).toEqual([1, 2, 3, 4]);
  });

  it('scores a multi-venue asset and attaches receipts', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.analyzeAsset(1, options);

    expect(bundle.lens.assetId).toBe(1);
    expect(bundle.lens.dispersion.pairs).toBe(3);
    expect(bundle.receipts).toHaveLength(5);
    expect(bundle.receiptHash).toHaveLength(64);
    expect(bundle.lens.flags).toContain('concentrated-volume');
  });

  it('marks a single-venue asset and its stale quote', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.analyzeAsset(3, options);

    expect(bundle.lens.dispersion.pairs).toBe(1);
    expect(bundle.lens.flags).toContain('single-market-pair');
    expect(bundle.lens.flags).toContain('stale-quote');
  });

  it('ranks assets by risk score when comparing', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundles = await service.compareAssets([1, 3], options);
    expect(bundles).toHaveLength(2);
    expect(bundles[0]?.lens.assetId).toBe(1);
    expect(bundles[1]?.lens.assetId).toBe(3);
  });

  it('exposes the metric explanations', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const explanations = service.explain();
    expect(explanations.length).toBeGreaterThanOrEqual(5);
    for (const explanation of explanations) {
      expect(explanation.formula.length).toBeGreaterThan(0);
      expect(explanation.why.length).toBeGreaterThan(0);
    }
  });

  it('cites the fixture file and the recorded request in each receipt', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.analyzeAsset(2, options);
    const dispersion = bundle.receipts.find((receipt) => receipt.metric === 'price_dispersion');
    const volatility = bundle.receipts.find(
      (receipt) => receipt.metric === 'historical_volatility',
    );

    expect(dispersion?.endpoint).toBe(`fixture://${fixturesDir}/market-pairs-2.json`);
    expect(dispersion?.request).toEqual({ rwa_id: 2, limit: 100 });
    expect(volatility?.endpoint).toBe(`fixture://${fixturesDir}/quotes-historical.json`);
    expect(bundle.sources.quote.endpoint).toBe(`fixture://${fixturesDir}/quotes-latest.json`);
    expect(bundle.lens.assetName).toBe('Synthetic Gold Token');
  });

  it('ranks thin, stale, single-venue assets above deep multi-venue ones', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundles = await service.compareAssets([1, 2, 3], options);
    const ranked = [...bundles]
      .sort((left, right) => right.lens.riskScore - left.lens.riskScore)
      .map((bundle) => bundle.lens.assetId);
    expect(ranked).toEqual([3, 2, 1]);
  });

  it('falls back to a placeholder asset when nothing names the id', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.analyzeAsset(999, options);
    expect(bundle.lens.assetName).toBe('asset-999');
    expect(bundle.lens.dispersion.pairs).toBe(0);
  });
});

describe('RwaLensService token fallback', () => {
  it('measures tokenized versions when the recorded market-pairs call failed', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.analyzeAsset(4, options);

    expect(bundle.lens.basis).toBe('tokens');
    expect(bundle.lens.marketPairsUnavailable).toContain('HTTP 403 error_code 1006');
    expect(bundle.lens.dispersion.pairs).toBe(3);
    expect(bundle.lens.dispersion.excluded.map((item) => item.label)).toEqual(['SSLVg']);
    expect(bundle.lens.flags).toContain('mixed-denominations');
    expect(bundle.receipts[0]?.endpoint).toBe(`fixture://${fixturesDir}/quotes-latest.json`);
  });

  it('keeps the market-pair basis when pairs exist', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.analyzeAsset(1, options);
    expect(bundle.lens.basis).toBe('market_pairs');
    expect(bundle.lens.marketPairsUnavailable).toBeNull();
  });
});

describe('RwaLensService over the live data source', () => {
  function fixturePayload(name: string): string {
    return readFileSync(join(fixturesDir, name), 'utf8');
  }

  it('composes quotes/latest, market-pairs/list and quotes/historical for one rwa_id', async () => {
    const requested: string[] = [];
    const client = new CmcClient(
      {
        apiKey: 'test-key',
        baseUrl: 'https://pro-api.coinmarketcap.com',
        timeoutMs: 1000,
        cacheTtlMs: 60_000,
      },
      async (input) => {
        const url = new URL(String(input));
        requested.push(`${url.pathname}?${url.searchParams.toString()}`);
        const byPath: Record<string, string> = {
          '/v5/real-world-assets/quotes/latest': 'quotes-latest.json',
          '/v5/real-world-assets/market-pairs/list': 'market-pairs-1.json',
          '/v5/real-world-assets/quotes/historical': 'quotes-historical.json',
        };
        const file = byPath[url.pathname];
        return file === undefined
          ? new Response('{}', { status: 404 })
          : new Response(fixturePayload(file), { status: 200 });
      },
    );
    const service = new RwaLensService(new LiveDataSource(client));

    const bundle = await service.analyzeAsset(1, options);

    expect(requested.sort()).toEqual([
      '/v5/real-world-assets/market-pairs/list?rwa_id=1&limit=100',
      '/v5/real-world-assets/quotes/historical?rwa_id=1&interval=daily&count=90',
      '/v5/real-world-assets/quotes/latest?rwa_id=1',
    ]);
    expect(bundle.lens.symbol).toBe('STBL');
    expect(bundle.lens.dispersion.pairs).toBe(3);
    expect(bundle.lens.volatility.observations).toBe(16);
    expect(bundle.sources.pairs.endpoint).toBe('/v5/real-world-assets/market-pairs/list');
    expect(bundle.sources.pairs.params).toEqual({ rwa_id: 1, limit: 100 });
  });

  it('falls back to tokens when market pairs answers 403 and says why', async () => {
    const client = new CmcClient(
      {
        apiKey: 'test-key',
        baseUrl: 'https://pro-api.coinmarketcap.com',
        timeoutMs: 1000,
        cacheTtlMs: 60_000,
      },
      async (input) => {
        const url = new URL(String(input));
        if (url.pathname === '/v5/real-world-assets/market-pairs/list') {
          return new Response(
            JSON.stringify({
              status: {
                error_code: '1006',
                error_message: "Your API Key subscription plan doesn't support this endpoint.",
                credit_count: 0,
              },
            }),
            { status: 403 },
          );
        }
        const byPath: Record<string, string> = {
          '/v5/real-world-assets/quotes/latest': 'quotes-latest.json',
          '/v5/real-world-assets/quotes/historical': 'quotes-historical.json',
        };
        const file = byPath[url.pathname];
        return file === undefined
          ? new Response('{}', { status: 404 })
          : new Response(fixturePayload(file), { status: 200 });
      },
    );
    const service = new RwaLensService(new LiveDataSource(client));

    const bundle = await service.analyzeAsset(4, options);

    expect(bundle.lens.basis).toBe('tokens');
    expect(bundle.lens.marketPairsUnavailable).toBe(
      "HTTP 403 error_code 1006: Your API Key subscription plan doesn't support this endpoint.",
    );
    expect(bundle.lens.dispersion.pairs).toBe(3);
    expect(bundle.receipts[0]?.endpoint).toBe('/v5/real-world-assets/quotes/latest');
  });

  it('still fails loudly on errors that are not API responses', async () => {
    const client = new CmcClient(
      {
        apiKey: 'test-key',
        baseUrl: 'https://pro-api.coinmarketcap.com',
        timeoutMs: 1000,
        cacheTtlMs: 60_000,
      },
      async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      },
    );
    const service = new RwaLensService(new LiveDataSource(client));
    await expect(service.analyzeAsset(1, options)).rejects.toThrow('ENOTFOUND');
  });
});

describe('RwaLensService.tokenIntegrity', () => {
  function dailyRows(closePrice: number): unknown[] {
    const rows: unknown[] = [];
    for (let day = 1; day <= 30; day += 1) {
      const date = `2026-10-${String(day).padStart(2, '0')}`;
      rows.push([
        closePrice, closePrice, closePrice, closePrice, 1000, 1_000_000,
        `${date}T00:00:00.000Z`, `${date}T00:00:00.000Z`, `${date}T00:00:00.000Z`,
        `${date}T23:59:59.999Z`,
      ]);
    }
    return rows;
  }

  function closeSourceClient(): CmcClient {
    const closesById: Record<string, number> = {
      '990041': 30.12,
      '990042': 30.31,
      '990043': 29.87,
      '990044': 0.9702,
    };
    return new CmcClient(
      { apiKey: 'test-key', baseUrl: 'https://pro-api.coinmarketcap.com', timeoutMs: 1000, cacheTtlMs: 60_000 },
      async (input) => {
        const url = new URL(String(input));
        const id = url.searchParams.get('id') ?? '';
        const close = closesById[id];
        if (close === undefined) {
          return new Response('{}', { status: 404 });
        }
        return new Response(
          JSON.stringify({ status: { error_code: '0' }, data: dailyRows(close) }),
          { status: 200 },
        );
      },
    );
  }

  it('flags the per-gram silver wrapper against its peers and leaves the others ok', async () => {
    const service = new RwaLensService(
      new FixtureDataSource(fixturesDir),
      new LiveTokenCloseSource(closeSourceClient()),
    );
    const bundle = await service.tokenIntegrity(4, { evaluatedAt: '2026-11-25T12:00:00.000Z' });

    expect(bundle).not.toBeNull();
    const findings = bundle?.result.findings ?? [];
    expect(findings).toHaveLength(4);
    const gram = findings.find((finding) => finding.symbol === 'SSLVg');
    const others = findings.filter((finding) => finding.symbol !== 'SSLVg');
    expect(gram?.status).toBe('flagged');
    expect(gram?.deviationDays).toBe(30);
    for (const other of others) {
      expect(other.status).toBe('ok');
    }
    expect(bundle?.receipt.metric).toBe('per_token_integrity');
    expect(bundle?.receipt.endpoint).toBe('/v5/cryptocurrency/ohlcv/historical');
    expect(bundle?.receipt.result).toBe(1);
  });

  it('returns null when no close source is configured', async () => {
    const service = new RwaLensService(new FixtureDataSource(fixturesDir));
    const bundle = await service.tokenIntegrity(4, {});
    expect(bundle).toBeNull();
  });

  it('returns null when the asset has no quote', async () => {
    const service = new RwaLensService(
      new FixtureDataSource(fixturesDir),
      new LiveTokenCloseSource(closeSourceClient()),
    );
    const bundle = await service.tokenIntegrity(404, {});
    expect(bundle).toBeNull();
  });
});
