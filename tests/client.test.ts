import { describe, expect, it } from 'vitest';
import {
  CmcApiError,
  CmcClient,
  MissingApiKeyError,
  describeFailure,
} from '../src/cmc-client.js';
import type { CmcConfig } from '../src/config.js';

const config: CmcConfig = {
  apiKey: 'test-key',
  baseUrl: 'https://pro-api.coinmarketcap.com',
  timeoutMs: 1000,
  cacheTtlMs: 60_000,
};

interface Recorded {
  url: string;
  headers: Record<string, string>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('CmcClient', () => {
  it('sends the Pro API key header and the expected endpoint', async () => {
    const calls: Recorded[] = [];
    const client = new CmcClient(config, async (input, init) => {
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return jsonResponse({ status: { error_code: 0 }, data: [] });
    });

    await client.getAssetQuote(7);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://pro-api.coinmarketcap.com/v5/real-world-assets/quotes/latest?rwa_id=7',
    );
    expect(calls[0]?.headers['X-CMC_PRO_API_KEY']).toBe('test-key');
  });

  it('serializes query parameters and skips empty ones', async () => {
    const calls: string[] = [];
    const client = new CmcClient(config, async (input) => {
      calls.push(String(input));
      return jsonResponse({ status: { error_code: 0 }, data: [] });
    });

    await client.getHistoricalQuotes(42, { interval: 'daily', count: 30 });

    expect(calls[0]).toContain('/v5/real-world-assets/quotes/historical?');
    expect(calls[0]).toContain('rwa_id=42');
    expect(calls[0]).toContain('interval=daily');
    expect(calls[0]).toContain('count=30');
    expect(calls[0]).not.toContain('time_start');
  });

  it('reuses the cached response inside the TTL', async () => {
    let callCount = 0;
    const client = new CmcClient(config, async () => {
      callCount += 1;
      return jsonResponse({ status: { error_code: 0 }, data: [] });
    });

    await client.getAssetQuote(1);
    await client.getAssetQuote(1);

    expect(callCount).toBe(1);
  });

  it('raises an api error for a non-success status', async () => {
    const client = new CmcClient(config, async () =>
      jsonResponse({ status: { error_code: 0 } }, 401),
    );

    await expect(client.getAssetQuote(1)).rejects.toBeInstanceOf(CmcApiError);
  });

  it('raises an api error when the payload reports an error code', async () => {
    const client = new CmcClient(config, async () =>
      jsonResponse({ status: { error_code: 1001, error_message: 'bad key' } }),
    );

    await expect(client.getAssetQuote(1)).rejects.toBeInstanceOf(CmcApiError);
  });

  it('refuses to call the network without an api key', async () => {
    const client = new CmcClient(
      { ...config, apiKey: null },
      async () => jsonResponse({ data: [] }),
    );

    await expect(client.getAssetQuote(1)).rejects.toBeInstanceOf(
      MissingApiKeyError,
    );
  });

  it('raises an api error when the payload reports a string error code', async () => {
    const client = new CmcClient(config, async () =>
      jsonResponse({ status: { error_code: '4001', error_message: 'invalid value' } }),
    );

    const failure = client.getAssetQuote(1);
    await expect(failure).rejects.toBeInstanceOf(CmcApiError);
    await expect(failure).rejects.toMatchObject({
      errorCode: '4001',
      errorMessage: 'invalid value',
    });
  });

  it('describes a failure in one line', () => {
    expect(describeFailure(403, '1006', 'plan')).toBe('HTTP 403 error_code 1006: plan');
    expect(describeFailure(null, 'network-error', '')).toBe('no HTTP response error_code network-error');
  });

  it('raises an api error for a body that is not JSON', async () => {
    const client = new CmcClient(config, async () => new Response('<html>', { status: 200 }));

    await expect(client.getAssetQuote(1)).rejects.toBeInstanceOf(CmcApiError);
  });

  it('asks market pairs for one rwa_id and clamps the page size to 250', async () => {
    const calls: string[] = [];
    const client = new CmcClient(config, async (input) => {
      calls.push(String(input));
      return jsonResponse({ status: { error_code: 0 }, data: { rwa_id: 3, market_pairs: [] } });
    });

    const markets = await client.getMarketPairs(3, 1000);

    expect(calls[0]).toBe(
      'https://pro-api.coinmarketcap.com/v5/real-world-assets/market-pairs/list?rwa_id=3&limit=250',
    );
    expect(markets.assetId).toBe(3);
  });

  it('calls the single issuer endpoint with a string issuer id', async () => {
    const calls: string[] = [];
    const client = new CmcClient(config, async (input) => {
      calls.push(String(input));
      return jsonResponse({
        status: { error_code: 0 },
        data: { issuer_id: '00000000000000000000a001', name: 'Synthetic Issuer' },
      });
    });

    const issuer = await client.getIssuer('00000000000000000000a001');

    expect(calls[0]).toBe(
      'https://pro-api.coinmarketcap.com/v5/real-world-assets/issuers?issuer_id=00000000000000000000a001',
    );
    expect(issuer?.name).toBe('Synthetic Issuer');
  });

  it('returns a raw response without throwing and keeps the key out of the URL', async () => {
    const client = new CmcClient(config, async () =>
      jsonResponse({ status: { error_code: 1002, error_message: 'API key missing.' } }, 401),
    );

    const raw = await client.requestRaw('/v5/real-world-assets/map', { limit: 5 });

    expect(raw.status).toBe(401);
    expect(raw.url).toBe('https://pro-api.coinmarketcap.com/v5/real-world-assets/map?limit=5');
    expect(raw.url).not.toContain('test-key');
    expect(raw.body).toContain('1002');
  });
});
