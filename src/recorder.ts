import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  CmcClient,
  MissingApiKeyError,
  RWA_ENDPOINTS,
  definedParams,
  parseJsonBody,
  type FetchLike,
  type QueryParams,
  type RwaEndpointName,
} from './cmc-client.js';
import type { CmcConfig } from './config.js';
import { HISTORY_COUNT, HISTORY_INTERVAL } from './data-source.js';
import {
  apiErrorCode,
  normalizeAssets,
  normalizeIssuers,
  payloadCreditCount,
  payloadStatus,
  pickString,
} from './normalize.js';
import {
  ENDPOINT_FILE_NAMES,
  MANIFEST_FILE,
  type ManifestEntry,
  type RecordingManifest,
  type SkippedEndpoint,
} from './recording.js';

export const RECORD_LIST_LIMIT = 10;
export const RECORD_PAIR_LIMIT = 100;
export const RECORD_ASSET_COUNT = 5;

export interface RecordingSink {
  write(file: string, contents: string): Promise<void>;
}

export interface RecordOptions {
  assetId?: number;
  issuerId?: string;
}

export interface RecordRequest {
  config: CmcConfig;
  sink: RecordingSink;
  options?: RecordOptions;
  fetchImpl?: FetchLike;
  clock?: () => Date;
}

export class SecretLeakError extends Error {
  constructor(where: string) {
    super(`refusing to write ${where}: it contains the API key`);
    this.name = 'SecretLeakError';
  }
}

export function directorySink(directory: string): RecordingSink {
  let prepared: Promise<string | undefined> | null = null;
  return {
    async write(file, contents) {
      prepared ??= mkdir(directory, { recursive: true });
      await prepared;
      await writeFile(join(directory, file), contents, 'utf8');
    },
  };
}

function assertNoSecret(text: string, secret: string, where: string): void {
  if (secret.length > 0 && text.includes(secret)) {
    throw new SecretLeakError(where);
  }
}

function errorMessageOf(payload: unknown): string | null {
  const status = payloadStatus(payload);
  return status === null ? null : pickString(status, ['error_message']);
}

interface StepResult {
  entry: ManifestEntry;
  payload: unknown;
}

class Recorder {
  readonly entries: ManifestEntry[] = [];
  readonly skipped: SkippedEndpoint[] = [];

  constructor(
    private readonly client: CmcClient,
    private readonly apiKey: string,
    private readonly sink: RecordingSink,
  ) {}

  async step(endpoint: RwaEndpointName, params: QueryParams): Promise<StepResult> {
    const path = RWA_ENDPOINTS[endpoint];
    const requestUrl = this.client.buildUrl(path, params);
    assertNoSecret(requestUrl, this.apiKey, `the ${endpoint} request URL`);
    const base = { endpoint, path, requestUrl, params: definedParams(params) };
    try {
      const raw = await this.client.requestRaw(path, params);
      assertNoSecret(raw.body, this.apiKey, `the ${endpoint} response`);
      const payload = parseJsonBody(raw.body);
      const errorCode = apiErrorCode(payload);
      const file = ENDPOINT_FILE_NAMES[endpoint];
      await this.sink.write(file, raw.body);
      const entry: ManifestEntry = {
        ...base,
        recordedAt: raw.fetchedAt,
        httpStatus: raw.status,
        ok: raw.status >= 200 && raw.status < 300 && payload !== null && errorCode === null,
        errorCode,
        errorMessage: errorMessageOf(payload),
        creditCount: payloadCreditCount(payload),
        file,
      };
      this.entries.push(entry);
      return { entry, payload };
    } catch (error: unknown) {
      if (error instanceof SecretLeakError) {
        throw error;
      }
      const entry: ManifestEntry = {
        ...base,
        recordedAt: new Date().toISOString(),
        httpStatus: null,
        ok: false,
        errorCode: 'network-error',
        errorMessage: error instanceof Error ? error.message : String(error),
        creditCount: null,
        file: null,
      };
      this.entries.push(entry);
      return { entry, payload: null };
    }
  }

  skip(endpoint: RwaEndpointName, reason: string): void {
    this.skipped.push({ endpoint, reason });
  }
}

export function chooseAssetIds(payload: unknown, requested: number | undefined): number[] {
  if (requested !== undefined) {
    return [requested];
  }
  const assets = normalizeAssets(payload);
  const withTokens = assets.filter((asset) => asset.hasTokens === true);
  return (withTokens.length > 0 ? withTokens : assets)
    .slice(0, RECORD_ASSET_COUNT)
    .map((asset) => asset.id);
}

function chooseIssuerId(payload: unknown, requested: string | undefined): string | null {
  if (requested !== undefined) {
    return requested;
  }
  return normalizeIssuers(payload)[0]?.id ?? null;
}

export async function recordLive(request: RecordRequest): Promise<RecordingManifest> {
  const apiKey = request.config.apiKey;
  if (apiKey === null) {
    throw new MissingApiKeyError();
  }
  const clock = request.clock ?? (() => new Date());
  const options = request.options ?? {};
  const client = new CmcClient(request.config, request.fetchImpl ?? fetch);
  const recorder = new Recorder(client, apiKey, request.sink);
  const startedAt = clock().toISOString();

  const list = await recorder.step('assetsList', { limit: RECORD_LIST_LIMIT });
  await recorder.step('map', { limit: RECORD_LIST_LIMIT });

  const assetIds = chooseAssetIds(list.payload, options.assetId);
  const [firstAssetId] = assetIds;
  const perAsset = ['info', 'quotesLatest', 'quotesHistorical', 'marketPairs'] as const;
  if (firstAssetId === undefined) {
    for (const endpoint of perAsset) {
      recorder.skip(endpoint, 'no rwa_id: assets/list returned no usable asset and --asset was not given');
    }
  } else {
    const rwaIds = assetIds.join(',');
    await recorder.step('info', { rwa_id: rwaIds });
    await recorder.step('quotesLatest', { rwa_id: rwaIds });
    await recorder.step('quotesHistorical', {
      rwa_id: rwaIds,
      interval: HISTORY_INTERVAL,
      count: HISTORY_COUNT,
    });
    await recorder.step('marketPairs', { rwa_id: firstAssetId, limit: RECORD_PAIR_LIMIT });
  }

  const issuers = await recorder.step('issuersList', { limit: RECORD_LIST_LIMIT });
  const issuerId = chooseIssuerId(issuers.payload, options.issuerId);
  if (issuerId === null) {
    recorder.skip('issuer', 'no issuer_id: issuers/list returned no issuer and --issuer was not given');
  } else {
    await recorder.step('issuer', { issuer_id: issuerId });
  }

  const manifest: RecordingManifest = {
    kind: 'live-recording',
    recordedAt: startedAt,
    baseUrl: request.config.baseUrl,
    entries: recorder.entries,
    skipped: recorder.skipped,
  };
  const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
  assertNoSecret(serialized, apiKey, 'the manifest');
  await request.sink.write(MANIFEST_FILE, serialized);
  return manifest;
}

export function recordingSucceeded(manifest: RecordingManifest): boolean {
  return manifest.skipped.length === 0 && manifest.entries.every((entry) => entry.ok);
}
