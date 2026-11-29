import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MissingApiKeyError } from '../src/cmc-client.js';
import type { CmcConfig } from '../src/config.js';
import { FixtureDataSource } from '../src/data-source.js';
import {
  RECORD_ASSET_COUNT,
  SecretLeakError,
  chooseAssetIds,
  directorySink,
  recordLive,
  recordingSucceeded,
  type RecordingSink,
} from '../src/recorder.js';
import { parseManifest } from '../src/recording.js';
import { RwaLensService } from '../src/service.js';

const FAKE_KEY = 'fake-key-for-tests-0000';

const config: CmcConfig = {
  apiKey: FAKE_KEY,
  baseUrl: 'https://pro-api.coinmarketcap.com',
  timeoutMs: 1000,
  cacheTtlMs: 60_000,
};

const status = { error_code: 0, error_message: '', elapsed: 1, credit_count: 1 };

const bodies: Record<string, unknown> = {
  '/v5/real-world-assets/assets/list': {
    status,
    data: {
      rwa_assets: [
        { rwa_id: 11, name: 'No Tokens', symbol: 'NT', has_tokens: false },
        { rwa_id: 12, name: 'Has Tokens', symbol: 'HT', has_tokens: true },
      ],
      total_size: 2,
      has_more: false,
    },
  },
  '/v5/real-world-assets/map': { status, data: { rwa_assets: [], total_size: 0, has_more: false } },
  '/v5/real-world-assets/info': { status, data: { rwa_assets: [{ rwa_id: 12 }] } },
  '/v5/real-world-assets/quotes/latest': {
    status,
    data: { rwa_assets: [{ rwa_id: 12, name: 'Has Tokens', symbol: 'HT', average_tokenized_price: 10 }] },
  },
  '/v5/real-world-assets/quotes/historical': {
    status,
    data: {
      rwa_assets: [
        {
          rwa_id: 12,
          quotes: [
            { timestamp: '2026-11-24T00:00:00.000Z', average_tokenized_price: 10 },
            { timestamp: '2026-11-25T00:00:00.000Z', average_tokenized_price: 10.5 },
          ],
        },
      ],
    },
  },
  '/v5/real-world-assets/market-pairs/list': {
    status,
    data: {
      rwa_id: 12,
      market_pairs: [
        {
          market_id: 1,
          exchange: { name: 'Venue' },
          quotes: [{ symbol: 'USD', price: 10, volume_24h: 100, last_updated: '2026-11-25T00:00:00.000Z' }],
        },
      ],
    },
  },
  '/v5/real-world-assets/issuers/list': {
    status,
    data: { issuers: [{ issuer_id: '00000000000000000000a001', name: 'Issuer' }] },
  },
  '/v5/real-world-assets/issuers': {
    status,
    data: { issuer_id: '00000000000000000000a001', name: 'Issuer' },
  },
};

interface Captured {
  urls: string[];
  headers: Record<string, string>[];
}

function fakeFetch(
  captured: Captured,
  override: (path: string) => Response | null = () => null,
): (input: string, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const url = new URL(input);
    captured.urls.push(input);
    captured.headers.push((init?.headers ?? {}) as Record<string, string>);
    const custom = override(url.pathname);
    if (custom !== null) {
      return custom;
    }
    const body = bodies[url.pathname];
    return body === undefined
      ? new Response('{}', { status: 404 })
      : new Response(JSON.stringify(body), { status: 200 });
  };
}

function memorySink(): RecordingSink & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    async write(file, contents) {
      files.set(file, contents);
    },
  };
}

const clock = (): Date => new Date('2026-11-26T09:00:00.000Z');

describe('chooseAssetIds', () => {
  const listOf = (count: number, hasTokens: boolean): unknown => ({
    data: {
      rwa_assets: Array.from({ length: count }, (_, index) => ({
        rwa_id: index + 1,
        has_tokens: hasTokens,
      })),
    },
  });

  it('takes the top assets that have tokens, up to the recording limit', () => {
    expect(chooseAssetIds(listOf(9, true), undefined)).toEqual([1, 2, 3, 4, 5]);
    expect(RECORD_ASSET_COUNT).toBe(5);
  });

  it('falls back to the top assets when none report tokens', () => {
    expect(chooseAssetIds(listOf(2, false), undefined)).toEqual([1, 2]);
  });

  it('uses only the requested asset when one is given', () => {
    expect(chooseAssetIds(listOf(9, true), 7)).toEqual([7]);
  });
});

describe('recordLive', () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('refuses to run without CMC_PRO_API_KEY and writes nothing', async () => {
    const sink = memorySink();
    const captured: Captured = { urls: [], headers: [] };
    await expect(
      recordLive({ config: { ...config, apiKey: null }, sink, fetchImpl: fakeFetch(captured) }),
    ).rejects.toBeInstanceOf(MissingApiKeyError);
    expect(sink.files.size).toBe(0);
    expect(captured.urls).toHaveLength(0);
  });

  it('records one raw payload per endpoint and a manifest', async () => {
    const sink = memorySink();
    const captured: Captured = { urls: [], headers: [] };
    const manifest = await recordLive({ config, sink, fetchImpl: fakeFetch(captured), clock });

    expect([...sink.files.keys()].sort()).toEqual([
      'assets-list.json',
      'info.json',
      'issuer.json',
      'issuers-list.json',
      'manifest.json',
      'map.json',
      'market-pairs.json',
      'quotes-historical.json',
      'quotes-latest.json',
    ]);
    expect(manifest.kind).toBe('live-recording');
    expect(manifest.recordedAt).toBe('2026-11-26T09:00:00.000Z');
    expect(manifest.entries.map((entry) => entry.endpoint)).toEqual([
      'assetsList',
      'map',
      'info',
      'quotesLatest',
      'quotesHistorical',
      'marketPairs',
      'issuersList',
      'issuer',
    ]);
    expect(recordingSucceeded(manifest)).toBe(true);
    const pairs = manifest.entries.find((entry) => entry.endpoint === 'marketPairs');
    expect(pairs?.requestUrl).toBe(
      'https://pro-api.coinmarketcap.com/v5/real-world-assets/market-pairs/list?rwa_id=12&limit=100',
    );
    const latest = manifest.entries.find((entry) => entry.endpoint === 'quotesLatest');
    expect(latest?.requestUrl).toBe(
      'https://pro-api.coinmarketcap.com/v5/real-world-assets/quotes/latest?rwa_id=12',
    );
    expect(pairs?.httpStatus).toBe(200);
    expect(pairs?.creditCount).toBe(1);
    expect(sink.files.get('market-pairs.json')).toBe(
      JSON.stringify(bodies['/v5/real-world-assets/market-pairs/list']),
    );
  });

  it('picks the first asset that has tokens unless one is requested', async () => {
    const chosen = await recordLive({
      config,
      sink: memorySink(),
      fetchImpl: fakeFetch({ urls: [], headers: [] }),
      clock,
    });
    expect(chosen.entries.find((entry) => entry.endpoint === 'info')?.params).toEqual({
      rwa_id: '12',
    });

    const requested = await recordLive({
      config,
      sink: memorySink(),
      fetchImpl: fakeFetch({ urls: [], headers: [] }),
      clock,
      options: { assetId: 11, issuerId: '00000000000000000000a00f' },
    });
    expect(requested.entries.find((entry) => entry.endpoint === 'info')?.params).toEqual({
      rwa_id: '11',
    });
    expect(requested.entries.find((entry) => entry.endpoint === 'issuer')?.params).toEqual({
      issuer_id: '00000000000000000000a00f',
    });
  });

  it('never writes the key, only sends it as a header', async () => {
    const sink = memorySink();
    const captured: Captured = { urls: [], headers: [] };
    await recordLive({ config, sink, fetchImpl: fakeFetch(captured), clock });

    for (const contents of sink.files.values()) {
      expect(contents).not.toContain(FAKE_KEY);
    }
    for (const url of captured.urls) {
      expect(url).not.toContain(FAKE_KEY);
    }
    expect(captured.headers.every((headers) => headers['X-CMC_PRO_API_KEY'] === FAKE_KEY)).toBe(
      true,
    );
  });

  it('refuses to write a response that echoes the key', async () => {
    const sink = memorySink();
    const echo = fakeFetch({ urls: [], headers: [] }, (path) =>
      path === '/v5/real-world-assets/map'
        ? new Response(JSON.stringify({ status, data: { echoed: FAKE_KEY } }), { status: 200 })
        : null,
    );
    await expect(recordLive({ config, sink, fetchImpl: echo, clock })).rejects.toBeInstanceOf(
      SecretLeakError,
    );
    expect([...sink.files.values()].some((contents) => contents.includes(FAKE_KEY))).toBe(false);
    expect(sink.files.has('manifest.json')).toBe(false);
  });

  it('keeps a failed request as failed and skips what depends on it', async () => {
    const sink = memorySink();
    const failing = fakeFetch({ urls: [], headers: [] }, (path) =>
      path === '/v5/real-world-assets/assets/list'
        ? new Response(
            JSON.stringify({
              status: { error_code: 1006, error_message: 'Plan not authorized', credit_count: 0 },
            }),
            { status: 403 },
          )
        : null,
    );
    const manifest = await recordLive({ config, sink, fetchImpl: failing, clock });

    const list = manifest.entries.find((entry) => entry.endpoint === 'assetsList');
    expect(list).toMatchObject({
      ok: false,
      httpStatus: 403,
      errorCode: '1006',
      errorMessage: 'Plan not authorized',
      file: 'assets-list.json',
    });
    expect(manifest.skipped.map((skip) => skip.endpoint)).toEqual([
      'info',
      'quotesLatest',
      'quotesHistorical',
      'marketPairs',
    ]);
    expect(recordingSucceeded(manifest)).toBe(false);
  });

  it('records a network failure without a file', async () => {
    const manifest = await recordLive({
      config,
      sink: memorySink(),
      fetchImpl: async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      },
      clock,
    });
    expect(manifest.entries[0]).toMatchObject({
      ok: false,
      httpStatus: null,
      errorCode: 'network-error',
      errorMessage: 'getaddrinfo ENOTFOUND',
      file: null,
    });
  });

  it('writes a directory the fixture source and the lens can replay', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'rwa-lens-record-'));
    directories.push(directory);
    const out = join(directory, 'live');
    await recordLive({
      config,
      sink: directorySink(out),
      fetchImpl: fakeFetch({ urls: [], headers: [] }),
      clock,
    });

    const manifest = parseManifest(
      JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as unknown,
      out,
    );
    expect(manifest.entries).toHaveLength(8);
    expect(readdirSync(out)).toHaveLength(9);

    const service = new RwaLensService(new FixtureDataSource(out));
    const bundle = await service.analyzeAsset(12, {
      now: Date.parse('2026-11-25T00:00:00.000Z'),
      staleAfterSeconds: 300,
    });
    expect(bundle.lens.symbol).toBe('HT');
    expect(bundle.lens.dispersion.pairs).toBe(1);
    expect(bundle.lens.volatility.observations).toBe(2);
    expect(bundle.receipts[0]?.endpoint).toBe(`fixture://${out}/market-pairs.json`);
  });
});
