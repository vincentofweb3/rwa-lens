import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CmcClient } from './cmc-client.js';
import { normalizeOhlcvCandles } from './normalize.js';
import type { OhlcvCandle } from './types.js';

export interface TokenCloseSource {
  getDailyCloses(cryptoId: number, days: number): Promise<OhlcvCandle[]>;
}

export class LiveTokenCloseSource implements TokenCloseSource {
  constructor(private readonly client: CmcClient) {}

  async getDailyCloses(cryptoId: number, days: number): Promise<OhlcvCandle[]> {
    return this.client.getOhlcvHistorical(cryptoId, { interval: '1d', count: days });
  }
}

export class FixtureTokenCloseSource implements TokenCloseSource {
  constructor(private readonly directory: string) {}

  async getDailyCloses(cryptoId: number, days: number): Promise<OhlcvCandle[]> {
    const path = join(this.directory, 'ohlcv', `${cryptoId}.json`);
    let raw: string;
    try {
      raw = await readFile(path, 'utf8');
    } catch {
      return [];
    }
    const candles = normalizeOhlcvCandles(JSON.parse(raw) as unknown);
    return candles.slice(-days);
  }
}
