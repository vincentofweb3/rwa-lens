import { existsSync } from 'node:fs';

export interface CmcConfig {
  apiKey: string | null;
  baseUrl: string;
  timeoutMs: number;
  cacheTtlMs: number;
}

export const DEFAULT_BASE_URL = 'https://pro-api.coinmarketcap.com';
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_CACHE_TTL_MS = 45_000;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): CmcConfig {
  const apiKey = env['CMC_PRO_API_KEY'];
  const baseUrl = env['CMC_BASE_URL'] ?? DEFAULT_BASE_URL;
  const timeoutMs = parsePositiveInt(env['CMC_TIMEOUT_MS'], DEFAULT_TIMEOUT_MS);
  const cacheTtlMs = parsePositiveInt(env['CMC_CACHE_TTL_MS'], DEFAULT_CACHE_TTL_MS);
  return {
    apiKey: apiKey && apiKey.length > 0 ? apiKey : null,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    timeoutMs,
    cacheTtlMs,
  };
}

export function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const DEFAULT_ENV_FILE = '.env';

export function loadEnvFileIfPresent(
  path: string = DEFAULT_ENV_FILE,
  exists: (path: string) => boolean = existsSync,
): boolean {
  if (typeof process.loadEnvFile !== 'function' || !exists(path)) {
    return false;
  }
  process.loadEnvFile(path);
  return true;
}
