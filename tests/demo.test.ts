import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LIVE_FIXTURE_DIR, SYNTHETIC_FIXTURE_DIR, defaultDemoDirectory } from '../src/cli.js';
import { loadEnvFileIfPresent } from '../src/config.js';
import {
  describeSource,
  formatExclusions,
  formatRequest,
  previewInputs,
  resolveEvaluationTime,
  runDemo,
} from '../src/demo.js';
import { ManifestError, parseManifest, type ManifestEntry } from '../src/recording.js';
import type { AssetLens } from '../src/types.js';

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url));

async function captureDemo(paceMs = 0): Promise<{ text: string; sleeps: number[] }> {
  const chunks: string[] = [];
  const sleeps: number[] = [];
  await runDemo({
    directory: fixturesDir,
    write: (text) => chunks.push(text),
    paceMs,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { text: chunks.join(''), sleeps };
}

describe('runDemo', () => {
  it('labels synthetic fixtures as synthetic and never as a live call', async () => {
    const { text } = await captureDemo();
    expect(text).toContain('SYNTHETIC fixtures');
    expect(text).toContain('no API call was made');
    expect(text).not.toContain('LIVE RECORDING');
  });

  it('prints all five sections, every asset and the receipt chain', async () => {
    const { text } = await captureDemo();
    for (const index of [1, 2, 3, 4, 5]) {
      expect(text).toContain(`[${index}/5]`);
    }
    for (const symbol of ['STBL', 'SGLD', 'SRET', 'SSLV']) {
      expect(text).toContain(symbol);
    }
    for (const metric of [
      'price_dispersion',
      'volume_concentration',
      'quote_freshness',
      'historical_volatility',
      'composite_risk',
    ]) {
      expect(text).toContain(metric);
    }
    expect(text).toMatch(/receipt hash {2}sha256 [0-9a-f]{64}/);
    expect(text).toContain('npm run rwa -- receipts --asset 3');
  });

  it('evaluates freshness at the recording time so replays are stable', async () => {
    const first = await runDemo({ directory: fixturesDir, write: () => undefined });
    const second = await runDemo({ directory: fixturesDir, write: () => undefined });
    expect(first.evaluatedAt).toBe('2026-11-25T12:00:00.000Z');
    expect(first.bundles.map((bundle) => bundle.receiptHash)).toEqual(
      second.bundles.map((bundle) => bundle.receiptHash),
    );
  });

  it('pauses between sections only when a pace is set', async () => {
    expect((await captureDemo(0)).sleeps).toEqual([]);
    expect((await captureDemo(250)).sleeps).toEqual([250, 250, 250, 250, 250]);
  });
});

describe('demo token fallback', () => {
  it('names the fallback basis and the market-pairs failure', async () => {
    const { text } = await captureDemo();
    expect(text).toContain('basis           tokenized versions from quotes/latest');
    expect(text).toContain('market pairs unavailable: HTTP 403 error_code 1006');
    expect(text).toContain('3 compared, 1 excluded as a different unit');
    expect(text).not.toContain('without a price');
  });

  it('lists each excluded price with its ratio to the reference', () => {
    const lines = formatExclusions({
      dispersion: {
        referencePrice: 3561.36,
        excluded: [
          {
            marketPairId: 3,
            venue: 'Comtech Gold',
            label: 'CGO',
            price: 114.51899469984764,
            ratioToReference: 0.032155,
          },
        ],
      },
    } as unknown as AssetLens);
    expect(lines).toEqual([
      '    excluded CGO (Comtech Gold) at 114.519 = 0.0322x the reference 3561.36: a different unit',
    ]);
  });
});

describe('demo formatting', () => {
  const entry: ManifestEntry = {
    endpoint: 'marketPairs',
    path: '/v5/real-world-assets/market-pairs/list',
    requestUrl: 'https://pro-api.coinmarketcap.com/v5/real-world-assets/market-pairs/list?rwa_id=1',
    params: { rwa_id: 1 },
    recordedAt: '2026-11-26T09:00:00.000Z',
    httpStatus: 403,
    ok: false,
    errorCode: '1006',
    errorMessage: 'Plan not authorized',
    creditCount: 0,
    file: 'market-pairs.json',
  };

  it('shows a failed live request as failed with its error code', () => {
    const line = formatRequest(entry, 'live-recording');
    expect(line).toContain('FAIL 403');
    expect(line).toContain('error_code=1006 Plan not authorized');
  });

  it('describes a live recording with its host and capture time', () => {
    const text = describeSource(
      {
        kind: 'live-recording',
        recordedAt: '2026-11-26T09:00:00.000Z',
        baseUrl: 'https://pro-api.coinmarketcap.com',
        entries: [],
        skipped: [],
      },
      'fixtures/live',
    );
    expect(text).toBe(
      'fixtures/live (LIVE RECORDING from https://pro-api.coinmarketcap.com, captured 2026-11-26T09:00:00.000Z)',
    );
  });

  it('prefers an explicit evaluation time over the recording time', () => {
    const manifest = {
      kind: 'synthetic' as const,
      recordedAt: '2026-11-25T12:00:00.000Z',
      baseUrl: '',
      entries: [],
      skipped: [],
    };
    expect(resolveEvaluationTime(manifest, 5)).toBe(5);
    expect(resolveEvaluationTime(manifest)).toBe(Date.parse('2026-11-25T12:00:00.000Z'));
  });

  it('rounds long decimals in input previews', () => {
    expect(previewInputs({ price: 3559.482332401816, count: 90 })).toBe(
      '{"price":3559.48,"count":90}',
    );
  });

  it('truncates long input previews', () => {
    const preview = previewInputs({ prices: Array.from({ length: 100 }, (_, index) => index) });
    expect(preview.length).toBe(110);
    expect(preview.endsWith('...')).toBe(true);
  });
});

describe('parseManifest', () => {
  it('rejects a manifest without a known kind', () => {
    expect(() => parseManifest({ kind: 'other' }, 'dir')).toThrow(ManifestError);
  });

  it('drops entries for unknown endpoints and marks file-less entries as not ok', () => {
    const manifest = parseManifest(
      {
        kind: 'live-recording',
        entries: [
          { endpoint: 'unknown', file: 'x.json', ok: true },
          { endpoint: 'map', ok: true },
        ],
      },
      'dir',
    );
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.ok).toBe(false);
  });
});

describe('defaultDemoDirectory', () => {
  it('replays the live recording when its manifest exists', () => {
    expect(defaultDemoDirectory(() => true)).toBe(LIVE_FIXTURE_DIR);
    expect(defaultDemoDirectory(() => false)).toBe(SYNTHETIC_FIXTURE_DIR);
  });
});

describe('loadEnvFileIfPresent', () => {
  it('does nothing when the file does not exist', () => {
    expect(loadEnvFileIfPresent('/nonexistent/.env', () => false)).toBe(false);
  });

  it('loads variables from an env file that exists', () => {
    const directory = mkdtempSync(join(tmpdir(), 'rwa-lens-env-'));
    const path = join(directory, 'test.env');
    writeFileSync(path, 'RWA_LENS_TEST_FLAG=loaded\n');
    try {
      expect(loadEnvFileIfPresent(path)).toBe(true);
      expect(process.env['RWA_LENS_TEST_FLAG']).toBe('loaded');
    } finally {
      delete process.env['RWA_LENS_TEST_FLAG'];
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
