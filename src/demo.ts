import { DEFAULT_STALE_AFTER_SECONDS, type AnalysisOptions } from './analyzer.js';
import { FixtureDataSource } from './data-source.js';
import type { ManifestEntry, RecordingManifest } from './recording.js';
import { RwaLensService, summarizeLens } from './service.js';
import type { AssetLens, LensBundle, MetricReceipt } from './types.js';

export interface DemoOptions {
  directory: string;
  write: (text: string) => void;
  now?: number;
  staleAfterSeconds?: number;
  paceMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface DemoResult {
  kind: RecordingManifest['kind'];
  evaluatedAt: string;
  bundles: LensBundle[];
}

const SECTION_COUNT = 5;
const INPUT_PREVIEW_CHARS = 110;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function describeSource(manifest: RecordingManifest, directory: string): string {
  if (manifest.kind === 'synthetic') {
    return `${directory} (SYNTHETIC fixtures in the documented response shape; no API call was made)`;
  }
  return `${directory} (LIVE RECORDING from ${manifest.baseUrl}, captured ${manifest.recordedAt})`;
}

export function resolveEvaluationTime(manifest: RecordingManifest, override?: number): number {
  if (override !== undefined && !Number.isNaN(override)) {
    return override;
  }
  const recorded = Date.parse(manifest.recordedAt);
  return Number.isNaN(recorded) ? Date.now() : recorded;
}

function statusLabel(entry: ManifestEntry, kind: RecordingManifest['kind']): string {
  if (kind === 'synthetic') {
    return 'SYNTH   ';
  }
  const status = entry.httpStatus === null ? '---' : String(entry.httpStatus);
  return `${entry.ok ? 'OK  ' : 'FAIL'} ${status}`;
}

export function formatRequest(entry: ManifestEntry, kind: RecordingManifest['kind']): string {
  const credits = entry.creditCount === null ? '' : `  credits=${entry.creditCount}`;
  const error =
    entry.ok || entry.errorCode === null
      ? ''
      : `  error_code=${entry.errorCode}${entry.errorMessage === null ? '' : ` ${entry.errorMessage}`}`;
  return `  ${statusLabel(entry, kind)}  ${entry.endpoint.padEnd(17)} GET ${entry.requestUrl}${credits}${error}`;
}

const PREVIEW_SIGNIFICANT_DIGITS = 6;

function roundForPreview(_key: string, value: unknown): unknown {
  return typeof value === 'number' && !Number.isInteger(value)
    ? Number(value.toPrecision(PREVIEW_SIGNIFICANT_DIGITS))
    : value;
}

export function previewInputs(inputs: Record<string, unknown>): string {
  const text = JSON.stringify(inputs, roundForPreview);
  return text.length > INPUT_PREVIEW_CHARS ? `${text.slice(0, INPUT_PREVIEW_CHARS - 3)}...` : text;
}

export function formatExclusions(lens: AssetLens): string[] {
  return lens.dispersion.excluded.map(
    (item) =>
      `    excluded ${item.label} (${item.venue}) at ${Number(item.price.toPrecision(PREVIEW_SIGNIFICANT_DIGITS))} = ${item.ratioToReference.toFixed(4)}x the reference ${Number(lens.dispersion.referencePrice.toPrecision(PREVIEW_SIGNIFICANT_DIGITS))}: a different unit`,
  );
}

export function formatReceipt(receipt: MetricReceipt): string {
  const result =
    typeof receipt.result === 'number' ? Number(receipt.result.toFixed(6)) : receipt.result;
  return [
    `  ${receipt.metric} = ${result ?? 'n/a'} ${receipt.units}`,
    `    source   ${receipt.endpoint} ${JSON.stringify(receipt.request)} at ${receipt.fetchedAt || 'unknown'}`,
    `    formula  ${receipt.formula}`,
    `    inputs   ${previewInputs(receipt.inputs)}`,
  ].join('\n');
}

export async function runDemo(options: DemoOptions): Promise<DemoResult> {
  const sleep = options.sleep ?? defaultSleep;
  const pace = async (): Promise<void> => {
    if ((options.paceMs ?? 0) > 0) {
      await sleep(options.paceMs ?? 0);
    }
  };
  const section = (index: number, title: string): void => {
    options.write(`\n[${index}/${SECTION_COUNT}] ${title}\n`);
  };

  const source = new FixtureDataSource(options.directory);
  const service = new RwaLensService(source);
  const manifest = await source.manifest();
  const now = resolveEvaluationTime(manifest, options.now);
  const evaluatedAt = new Date(now).toISOString();
  const analysis: AnalysisOptions = {
    now,
    staleAfterSeconds: options.staleAfterSeconds ?? DEFAULT_STALE_AFTER_SECONDS,
  };

  options.write('RWA Lens: can you trust this tokenized asset price?\n');
  options.write(`source     ${describeSource(manifest, options.directory)}\n`);
  options.write(`evaluated  ${evaluatedAt}\n`);
  await pace();

  section(1, 'Requests behind this run');
  for (const entry of manifest.entries) {
    options.write(`${formatRequest(entry, manifest.kind)}\n`);
  }
  for (const skipped of manifest.skipped) {
    options.write(`  SKIP      ${skipped.endpoint.padEnd(17)} ${skipped.reason}\n`);
  }
  await pace();

  section(2, 'Assets');
  const assets = await service.listAssets();
  for (const asset of assets) {
    options.write(
      `  ${String(asset.id).padStart(6)}  ${asset.symbol.padEnd(8)} ${asset.type.padEnd(20)} ${asset.name}\n`,
    );
  }
  await pace();

  section(3, 'Lens per asset');
  const assetIds = await source.analyzableAssetIds();
  const bundles = await service.compareAssets(assetIds, analysis);
  for (const bundle of bundles) {
    options.write(`${summarizeLens(bundle.lens)}\n  receipt hash    ${bundle.receiptHash}\n\n`);
  }
  await pace();

  const ranked = [...bundles].sort((left, right) => right.lens.riskScore - left.lens.riskScore);
  const focus = ranked[0];
  section(4, `Receipt chain${focus === undefined ? '' : ` for ${focus.lens.symbol || focus.lens.assetName}`}`);
  if (focus !== undefined) {
    for (const receipt of focus.receipts) {
      options.write(`${formatReceipt(receipt)}\n`);
      if (receipt.metric === 'price_dispersion') {
        for (const line of formatExclusions(focus.lens)) {
          options.write(`${line}\n`);
        }
      }
    }
    options.write(`  receipt hash  sha256 ${focus.receiptHash}\n`);
    options.write(
      `  reproduce     npm run rwa -- receipts --asset ${focus.lens.assetId} --fixture ${options.directory} --now ${evaluatedAt}\n`,
    );
  } else {
    options.write('  no asset in this recording has market pairs or tokenized versions to analyse\n');
  }
  await pace();

  section(5, 'Triage ranking (highest risk first)');
  ranked.forEach((bundle, index) => {
    const flags = bundle.lens.flags.length > 0 ? bundle.lens.flags.join(', ') : 'none';
    options.write(
      `  ${index + 1}. ${bundle.lens.riskScore.toFixed(2).padStart(6)}  ${(bundle.lens.symbol || bundle.lens.assetName).padEnd(8)} ${flags}\n`,
    );
  });

  return { kind: manifest.kind, evaluatedAt, bundles };
}
