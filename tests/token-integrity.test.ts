import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeOhlcvCandles } from '../src/normalize.js';
import { FixtureTokenCloseSource } from '../src/ohlcv-source.js';
import {
  computeTokenIntegrity,
  describeFinding,
  isWeekend,
  peerMedianByDate,
  type TokenCloseSeries,
} from '../src/token-integrity.js';

const WEEKDAYS = [
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-19',
  '2026-11-20',
  '2026-11-23',
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
];
const WEEKEND_DAYS = ['2026-11-21', '2026-11-22'];
const ALL_DAYS = [
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-19',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22',
  '2026-11-23',
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
];

describe('isWeekend', () => {
  it('names Saturday and Sunday as the weekend in UTC', () => {
    expect(isWeekend('2026-11-21')).toBe(true);
    expect(isWeekend('2026-11-22')).toBe(true);
    for (const day of WEEKDAYS) {
      expect(isWeekend(day)).toBe(false);
    }
  });
});

function steady(symbol: string, issuerName: string, cryptoId: number): TokenCloseSeries {
  return {
    cryptoId,
    symbol,
    issuerName,
    closes: ALL_DAYS.map((date) => ({ date, price: 100 })),
  };
}

describe('computeTokenIntegrity', () => {
  it('reports ok for tokens that track the peer median every day', () => {
    const a = steady('TOKA', 'Issuer A', 1);
    const b = steady('TOKB', 'Issuer B', 2);
    const findings = computeTokenIntegrity([a, b]);
    expect(findings).toHaveLength(2);
    for (const finding of findings) {
      expect(finding.status).toBe('ok');
      expect(finding.deviationDays).toBe(0);
      expect(finding.maxDeviationPct).toBe(0);
    }
  });

  it('flags the days a token leaves the level its peers agree on, split by weekday and weekend', () => {
    const a = steady('TOKA', 'Issuer A', 1);
    const b = steady('TOKB', 'Issuer B', 2);
    const deviating: TokenCloseSeries = {
      cryptoId: 3,
      symbol: 'TOKC',
      issuerName: 'Issuer C',
      closes: ALL_DAYS.map((date) => {
        if (date === '2026-11-19') {
          return { date, price: 110 };
        }
        if (date === '2026-11-21') {
          return { date, price: 112 };
        }
        if (date === '2026-11-24') {
          return { date, price: 93 };
        }
        return { date, price: 100 };
      }),
    };
    const findings = computeTokenIntegrity([a, b, deviating]);
    const [findingA, findingB, findingC] = findings;
    expect(findingA?.status).toBe('ok');
    expect(findingB?.status).toBe('ok');
    expect(findingC?.status).toBe('flagged');
    expect(findingC?.deviationDays).toBe(3);
    expect(findingC?.weekdayDeviationDays).toBe(2);
    expect(findingC?.weekendDeviationDays).toBe(1);
    expect(findingC?.maxDeviationPct).toBeCloseTo(0.12, 10);
    expect(describeFinding(findingC as (typeof findings)[number])).toContain(
      '3 flagged day(s) (2 weekday, 1 weekend)',
    );
  });

  it('reports not-enough-history instead of inventing a value', () => {
    const thin: TokenCloseSeries = {
      cryptoId: 4,
      symbol: 'THIN',
      issuerName: 'Issuer D',
      closes: WEEKEND_DAYS.map((date) => ({ date, price: 50 })),
    };
    const [finding] = computeTokenIntegrity([thin]);
    expect(finding?.status).toBe('not-enough-history');
    expect(finding?.days).toBe(2);
    expect(finding?.deviationDays).toBe(0);
    expect(describeFinding(finding as NonNullable<typeof finding>)).toContain(
      'not enough history',
    );
  });

  it('ignores dates where fewer than two tokens are priced when computing the peer median', () => {
    const lonely: TokenCloseSeries = {
      cryptoId: 5,
      symbol: 'LONE',
      issuerName: 'Issuer E',
      closes: [{ date: '2026-11-30', price: 999 }],
    };
    expect(peerMedianByDate([lonely]).size).toBe(0);
  });
});

describe('normalizeOhlcvCandles', () => {
  const row = [
    100.1, 101.2, 99.5, 100.8, 12345, 67890,
    '2026-11-16T00:00:00.000Z',
    '2026-11-16T04:00:00.000Z',
    '2026-11-16T20:00:00.000Z',
    '2026-11-16T23:59:59.999Z',
  ];

  it('reads the documented positional candle shape', () => {
    const candles = normalizeOhlcvCandles({
      status: { error_code: '0' },
      data: [row],
    });
    expect(candles).toHaveLength(1);
    expect(candles[0]).toEqual({
      open: 100.1,
      high: 101.2,
      low: 99.5,
      close: 100.8,
      volume: 12345,
      marketCap: 67890,
      openTime: '2026-11-16T00:00:00.000Z',
      highTime: '2026-11-16T04:00:00.000Z',
      lowTime: '2026-11-16T20:00:00.000Z',
      closeTime: '2026-11-16T23:59:59.999Z',
    });
  });

  it('skips a row that is not an array, too short, or missing close or closeTime', () => {
    const candles = normalizeOhlcvCandles({
      status: { error_code: '0' },
      data: [
        row,
        { not: 'an array' },
        [1, 2, 3],
        [100, 101, 99, null, 1, 1, 't', 't', 't', '2026-11-17T00:00:00.000Z'],
        [100, 101, 99, 100, 1, 1, 't', 't', 't', null],
      ],
    });
    expect(candles).toHaveLength(1);
  });

  it('returns an empty array when data is not an array', () => {
    expect(normalizeOhlcvCandles({ status: { error_code: '0' }, data: {} })).toEqual([]);
    expect(normalizeOhlcvCandles(null)).toEqual([]);
  });
});

describe('FixtureTokenCloseSource', () => {
  it('reads a recorded candle file and slices to the requested window', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'rwa-lens-ohlcv-'));
    try {
      mkdirSync(join(directory, 'ohlcv'));
      const row = (close: number, date: string): unknown[] => [
        close, close, close, close, 1000, 1_000_000, `${date}T00:00:00.000Z`,
        `${date}T00:00:00.000Z`, `${date}T00:00:00.000Z`, `${date}T23:59:59.999Z`,
      ];
      writeFileSync(
        join(directory, 'ohlcv', '42.json'),
        JSON.stringify({
          status: { error_code: '0' },
          data: [row(100, '2026-11-16'), row(101, '2026-11-17'), row(102, '2026-11-18')],
        }),
      );
      const source = new FixtureTokenCloseSource(directory);
      const candles = await source.getDailyCloses(42, 2);
      expect(candles).toHaveLength(2);
      expect(candles[0]?.close).toBe(101);
      expect(candles[1]?.close).toBe(102);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('returns an empty array when no recording exists for that crypto id', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'rwa-lens-ohlcv-'));
    try {
      const source = new FixtureTokenCloseSource(directory);
      await expect(source.getDailyCloses(999, 30)).resolves.toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
