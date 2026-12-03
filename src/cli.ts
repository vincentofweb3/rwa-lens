import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  DEFAULT_STALE_AFTER_SECONDS,
  type AnalysisOptions,
} from './analyzer.js';
import { CmcClient, MissingApiKeyError } from './cmc-client.js';
import { loadConfig, loadEnvFileIfPresent } from './config.js';
import { FixtureDataSource, LiveDataSource, type RwaDataSource } from './data-source.js';
import { runDemo } from './demo.js';
import { FixtureTokenCloseSource, LiveTokenCloseSource, type TokenCloseSource } from './ohlcv-source.js';
import { directorySink, recordLive, recordingSucceeded } from './recorder.js';
import { MANIFEST_FILE } from './recording.js';
import {
  DEFAULT_INTEGRITY_HISTORY_DAYS,
  RwaLensService,
  summarizeLens,
  summarizeReceipts,
} from './service.js';
import { describeFinding } from './token-integrity.js';

export const LIVE_FIXTURE_DIR = 'fixtures/live';
export const SYNTHETIC_FIXTURE_DIR = 'fixtures';

const USAGE = `rwa-lens — dispersion, concentration, freshness and volatility for tokenized assets

Usage:
  npm run rwa -- list [--limit <n>] [--json]
  npm run rwa -- lens --asset <rwa_id> [--json] [--now <iso>] [--stale-seconds <n>]
  npm run rwa -- compare --assets <id,id,id> [--json]
  npm run rwa -- receipts --asset <rwa_id> [--json]
  npm run rwa -- explain [--json]
  npm run rwa -- record --out <dir> [--asset <rwa_id>] [--issuer <issuer_id>]
  npm run rwa -- demo [--fixture <dir>] [--pace <ms>] [--now <iso>]
  npm run rwa -- integrity --asset <rwa_id> [--json] [--days <n>]

Global flags:
  --fixture <dir>     read a recorded or synthetic fixture directory instead of calling the live API
  --json              emit JSON instead of a text summary
  --now <iso>         treat this timestamp as the current time
  --stale-seconds <n> quote age after which a quote counts as stale (default ${DEFAULT_STALE_AFTER_SECONDS})

record needs CMC_PRO_API_KEY in the environment or in ./.env. It writes one raw response per
endpoint and a ${MANIFEST_FILE} with the request URL, timestamp and endpoint name. The key is never written.
demo needs no key. Without --fixture it replays ${LIVE_FIXTURE_DIR} when a recording exists, otherwise ${SYNTHETIC_FIXTURE_DIR}.
integrity is experimental and separate from lens/compare/demo: one /v5/cryptocurrency/ohlcv/historical
request per priced token (default ${DEFAULT_INTEGRITY_HISTORY_DAYS} daily closes, costing credits live), not folded into composite_risk.
`;

type ParsedValues = Record<string, string | boolean | undefined>;

function stringFlag(values: ParsedValues, name: string): string | undefined {
  const value = values[name];
  return typeof value === 'string' ? value : undefined;
}

function buildSource(values: ParsedValues): RwaDataSource {
  const fixture = stringFlag(values, 'fixture');
  if (fixture !== undefined) {
    return new FixtureDataSource(fixture);
  }
  return new LiveDataSource(new CmcClient(loadConfig()));
}

function buildCloseSource(values: ParsedValues): TokenCloseSource {
  const fixture = stringFlag(values, 'fixture');
  if (fixture !== undefined) {
    return new FixtureTokenCloseSource(fixture);
  }
  return new LiveTokenCloseSource(new CmcClient(loadConfig()));
}

function requireAssetId(values: ParsedValues, command: string): number {
  const assetId = Number.parseInt(stringFlag(values, 'asset') ?? '', 10);
  if (Number.isNaN(assetId)) {
    throw new Error(`${command} requires --asset <rwa_id>`);
  }
  return assetId;
}

function write(text: string): void {
  process.stdout.write(text);
}

export function defaultDemoDirectory(exists: (path: string) => boolean = existsSync): string {
  return exists(join(LIVE_FIXTURE_DIR, MANIFEST_FILE)) ? LIVE_FIXTURE_DIR : SYNTHETIC_FIXTURE_DIR;
}

async function runRecord(values: ParsedValues): Promise<void> {
  const out = stringFlag(values, 'out');
  if (out === undefined) {
    throw new Error('record requires --out <dir>, for example --out fixtures/live');
  }
  const config = loadConfig();
  if (config.apiKey === null) {
    throw new MissingApiKeyError();
  }
  const assetRaw = stringFlag(values, 'asset');
  const assetId = assetRaw === undefined ? undefined : Number.parseInt(assetRaw, 10);
  const issuerId = stringFlag(values, 'issuer');
  const manifest = await recordLive({
    config,
    sink: directorySink(out),
    options: {
      ...(assetId === undefined || Number.isNaN(assetId) ? {} : { assetId }),
      ...(issuerId === undefined ? {} : { issuerId }),
    },
  });
  write(`recorded ${manifest.entries.length} requests into ${out} at ${manifest.recordedAt}\n`);
  for (const entry of manifest.entries) {
    const status = entry.httpStatus === null ? '---' : String(entry.httpStatus);
    const detail = entry.ok ? '' : `  error_code=${entry.errorCode ?? 'unknown'} ${entry.errorMessage ?? ''}`;
    write(`  ${entry.ok ? 'OK  ' : 'FAIL'} ${status}  ${entry.endpoint.padEnd(17)} ${entry.requestUrl}${detail}\n`);
  }
  for (const skipped of manifest.skipped) {
    write(`  SKIP      ${skipped.endpoint.padEnd(17)} ${skipped.reason}\n`);
  }
  if (!recordingSucceeded(manifest)) {
    process.exitCode = 1;
  }
}

async function runDemoCommand(values: ParsedValues): Promise<void> {
  const nowRaw = stringFlag(values, 'now');
  const paceRaw = stringFlag(values, 'pace');
  const pace = paceRaw === undefined ? 0 : Number.parseInt(paceRaw, 10);
  const now = nowRaw === undefined ? undefined : Date.parse(nowRaw);
  await runDemo({
    directory: stringFlag(values, 'fixture') ?? defaultDemoDirectory(),
    write,
    paceMs: Number.isNaN(pace) ? 0 : pace,
    ...(now === undefined || Number.isNaN(now) ? {} : { now }),
  });
}

async function main(): Promise<void> {
  loadEnvFileIfPresent();
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      fixture: { type: 'string' },
      json: { type: 'boolean' },
      asset: { type: 'string' },
      assets: { type: 'string' },
      issuer: { type: 'string' },
      out: { type: 'string' },
      pace: { type: 'string' },
      limit: { type: 'string' },
      days: { type: 'string' },
      now: { type: 'string' },
      'stale-seconds': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  const command = positionals[0] ?? 'help';
  if (values['help'] === true || command === 'help') {
    write(USAGE);
    return;
  }
  if (command === 'record') {
    await runRecord(values);
    return;
  }
  if (command === 'demo') {
    await runDemoCommand(values);
    return;
  }

  const service = new RwaLensService(buildSource(values), buildCloseSource(values));
  const nowRaw = stringFlag(values, 'now');
  const now = nowRaw === undefined ? Date.now() : Date.parse(nowRaw);
  const staleRaw = stringFlag(values, 'stale-seconds');
  const staleAfterSeconds =
    staleRaw === undefined ? DEFAULT_STALE_AFTER_SECONDS : Number.parseInt(staleRaw, 10);
  const options: AnalysisOptions = {
    now: Number.isNaN(now) ? Date.now() : now,
    staleAfterSeconds: Number.isNaN(staleAfterSeconds)
      ? DEFAULT_STALE_AFTER_SECONDS
      : staleAfterSeconds,
  };
  const asJson = values['json'] === true;

  switch (command) {
    case 'list': {
      const assets = await service.listAssets();
      const limitRaw = stringFlag(values, 'limit');
      const limit = limitRaw === undefined ? assets.length : Number.parseInt(limitRaw, 10);
      const selected = assets.slice(0, Number.isNaN(limit) ? assets.length : limit);
      if (asJson) {
        write(`${JSON.stringify(selected, null, 2)}\n`);
        return;
      }
      for (const asset of selected) {
        write(
          `${String(asset.id).padStart(6)}  ${asset.symbol.padEnd(10)} ${asset.type.padEnd(20)} ${asset.name}\n`,
        );
      }
      return;
    }
    case 'lens': {
      const bundle = await service.analyzeAsset(requireAssetId(values, 'lens'), options);
      if (asJson) {
        write(`${JSON.stringify(bundle, null, 2)}\n`);
        return;
      }
      write(`${summarizeLens(bundle.lens)}\n`);
      write(`receipt ${bundle.receiptHash}\n`);
      return;
    }
    case 'compare': {
      const ids = (stringFlag(values, 'assets') ?? '')
        .split(',')
        .map((part) => Number.parseInt(part.trim(), 10))
        .filter((value) => !Number.isNaN(value));
      if (ids.length === 0) {
        throw new Error('compare requires --assets <id,id>');
      }
      const bundles = await service.compareAssets(ids, options);
      if (asJson) {
        write(`${JSON.stringify(bundles, null, 2)}\n`);
        return;
      }
      for (const bundle of bundles) {
        write(`${summarizeLens(bundle.lens)}\n\n`);
      }
      return;
    }
    case 'receipts': {
      const bundle = await service.analyzeAsset(requireAssetId(values, 'receipts'), options);
      if (asJson) {
        write(`${JSON.stringify(bundle.receipts, null, 2)}\n`);
        return;
      }
      write(`${summarizeReceipts(bundle.receipts)}\n`);
      write(`receipt ${bundle.receiptHash}\n`);
      return;
    }
    case 'integrity': {
      const assetId = requireAssetId(values, 'integrity');
      const daysRaw = stringFlag(values, 'days');
      const days = daysRaw === undefined ? undefined : Number.parseInt(daysRaw, 10);
      const bundle = await service.tokenIntegrity(assetId, {
        ...(days === undefined || Number.isNaN(days) ? {} : { days }),
        evaluatedAt: new Date(options.now).toISOString(),
      });
      if (bundle === null) {
        write(`no token-close source or no priced tokens for asset ${assetId}\n`);
        return;
      }
      if (asJson) {
        write(`${JSON.stringify(bundle, null, 2)}\n`);
        return;
      }
      write(
        `per-token integrity (/v5/cryptocurrency/ohlcv/historical, ${stringFlag(values, 'days') ?? String(DEFAULT_INTEGRITY_HISTORY_DAYS)} daily closes per priced token, experimental, not in composite_risk)\n`,
      );
      for (const finding of bundle.result.findings) {
        write(`  ${describeFinding(finding)}\n`);
      }
      write(`receipt tokens_flagged=${String(bundle.receipt.result)}\n`);
      return;
    }
    case 'explain': {
      const descriptions = service.explain();
      if (asJson) {
        write(`${JSON.stringify(descriptions, null, 2)}\n`);
        return;
      }
      for (const description of descriptions) {
        write(
          `${description.metric}\n  ${description.meaning}\n  ${description.formula}\n  why: ${description.why}\n\n`,
        );
      }
      return;
    }
    default:
      write(USAGE);
      process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith('cli.ts') === true || process.argv[1]?.endsWith('cli.js') === true) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
