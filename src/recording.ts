import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RWA_ENDPOINTS, type RwaEndpointName } from './cmc-client.js';
import { asRecord, pickNumber, pickString } from './normalize.js';

export const MANIFEST_FILE = 'manifest.json';

export const ENDPOINT_FILE_NAMES: Record<RwaEndpointName, string> = {
  map: 'map.json',
  info: 'info.json',
  assetsList: 'assets-list.json',
  quotesLatest: 'quotes-latest.json',
  quotesHistorical: 'quotes-historical.json',
  marketPairs: 'market-pairs.json',
  issuersList: 'issuers-list.json',
  issuer: 'issuer.json',
};

export type RecordingKind = 'live-recording' | 'synthetic';

export interface ManifestEntry {
  endpoint: RwaEndpointName;
  path: string;
  requestUrl: string;
  params: Record<string, string | number>;
  recordedAt: string;
  httpStatus: number | null;
  ok: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  creditCount: number | null;
  file: string | null;
}

export interface SkippedEndpoint {
  endpoint: RwaEndpointName;
  reason: string;
}

export interface RecordingManifest {
  kind: RecordingKind;
  recordedAt: string;
  baseUrl: string;
  entries: ManifestEntry[];
  skipped: SkippedEndpoint[];
}

export class ManifestError extends Error {
  constructor(directory: string, detail: string) {
    super(`${join(directory, MANIFEST_FILE)}: ${detail}`);
    this.name = 'ManifestError';
  }
}

function isEndpointName(value: string): value is RwaEndpointName {
  return Object.hasOwn(RWA_ENDPOINTS, value);
}

function readParams(value: unknown): Record<string, string | number> {
  const record = asRecord(value) ?? {};
  const params: Record<string, string | number> = {};
  for (const [key, item] of Object.entries(record)) {
    if (typeof item === 'string' || typeof item === 'number') {
      params[key] = item;
    }
  }
  return params;
}

function readEntry(value: unknown): ManifestEntry | null {
  const record = asRecord(value);
  if (record === null) {
    return null;
  }
  const endpoint = pickString(record, ['endpoint']);
  if (endpoint === null || !isEndpointName(endpoint)) {
    return null;
  }
  const file = pickString(record, ['file']);
  return {
    endpoint,
    path: pickString(record, ['path']) ?? RWA_ENDPOINTS[endpoint],
    requestUrl: pickString(record, ['requestUrl']) ?? '',
    params: readParams(record['params']),
    recordedAt: pickString(record, ['recordedAt']) ?? '',
    httpStatus: pickNumber(record, ['httpStatus']),
    ok: record['ok'] === true && file !== null,
    errorCode: pickString(record, ['errorCode']),
    errorMessage: pickString(record, ['errorMessage']),
    creditCount: pickNumber(record, ['creditCount']),
    file,
  };
}

function readSkipped(value: unknown): SkippedEndpoint | null {
  const record = asRecord(value);
  if (record === null) {
    return null;
  }
  const endpoint = pickString(record, ['endpoint']);
  if (endpoint === null || !isEndpointName(endpoint)) {
    return null;
  }
  return { endpoint, reason: pickString(record, ['reason']) ?? '' };
}

export function parseManifest(value: unknown, directory: string): RecordingManifest {
  const record = asRecord(value);
  if (record === null) {
    throw new ManifestError(directory, 'manifest is not a JSON object');
  }
  const kind = record['kind'];
  if (kind !== 'live-recording' && kind !== 'synthetic') {
    throw new ManifestError(directory, 'kind must be "live-recording" or "synthetic"');
  }
  const entries = Array.isArray(record['entries'])
    ? record['entries'].map(readEntry).filter((entry) => entry !== null)
    : [];
  const skipped = Array.isArray(record['skipped'])
    ? record['skipped'].map(readSkipped).filter((entry) => entry !== null)
    : [];
  return {
    kind,
    recordedAt: pickString(record, ['recordedAt']) ?? '',
    baseUrl: pickString(record, ['baseUrl']) ?? '',
    entries,
    skipped,
  };
}

export async function readManifest(directory: string): Promise<RecordingManifest> {
  const contents = await readFile(join(directory, MANIFEST_FILE), 'utf8');
  return parseManifest(JSON.parse(contents) as unknown, directory);
}
