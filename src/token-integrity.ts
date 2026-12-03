import type { TokenIntegrityFinding } from './types.js';

export const MIN_HISTORY_DAYS = 10;
export const DEVIATION_THRESHOLD_PCT = 0.05;

export interface DailyClose {
  date: string;
  price: number;
}

export interface TokenCloseSeries {
  cryptoId: number;
  symbol: string;
  issuerName: string;
  closes: DailyClose[];
}

export function isWeekend(isoDate: string): boolean {
  const day = new Date(`${isoDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}

export function peerMedianByDate(series: readonly TokenCloseSeries[]): Map<string, number> {
  const pricesByDate = new Map<string, number[]>();
  for (const token of series) {
    for (const close of token.closes) {
      const existing = pricesByDate.get(close.date);
      if (existing === undefined) {
        pricesByDate.set(close.date, [close.price]);
      } else {
        existing.push(close.price);
      }
    }
  }
  const medianByDate = new Map<string, number>();
  for (const [date, prices] of pricesByDate) {
    if (prices.length < 2) {
      continue;
    }
    const sorted = [...prices].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    const median =
      sorted.length % 2 === 1
        ? (sorted[middle] as number)
        : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
    medianByDate.set(date, median);
  }
  return medianByDate;
}

export function computeTokenIntegrity(
  series: readonly TokenCloseSeries[],
  minHistoryDays: number = MIN_HISTORY_DAYS,
  deviationThresholdPct: number = DEVIATION_THRESHOLD_PCT,
): TokenIntegrityFinding[] {
  const medianByDate = peerMedianByDate(series);
  return series.map((token) => {
    const days = token.closes.length;
    if (days < minHistoryDays) {
      return {
        cryptoId: token.cryptoId,
        symbol: token.symbol,
        issuerName: token.issuerName,
        days,
        deviationDays: 0,
        weekdayDeviationDays: 0,
        weekendDeviationDays: 0,
        maxDeviationPct: 0,
        status: 'not-enough-history',
      };
    }
    let deviationDays = 0;
    let weekdayDeviationDays = 0;
    let weekendDeviationDays = 0;
    let maxDeviationPct = 0;
    for (const close of token.closes) {
      const median = medianByDate.get(close.date);
      if (median === undefined || median === 0) {
        continue;
      }
      const deviationPct = Math.abs(close.price - median) / median;
      maxDeviationPct = Math.max(maxDeviationPct, deviationPct);
      if (deviationPct > deviationThresholdPct) {
        deviationDays += 1;
        if (isWeekend(close.date)) {
          weekendDeviationDays += 1;
        } else {
          weekdayDeviationDays += 1;
        }
      }
    }
    return {
      cryptoId: token.cryptoId,
      symbol: token.symbol,
      issuerName: token.issuerName,
      days,
      deviationDays,
      weekdayDeviationDays,
      weekendDeviationDays,
      maxDeviationPct,
      status: deviationDays > 0 ? 'flagged' : 'ok',
    };
  });
}

export const TOKEN_INTEGRITY_FORMULA =
  'for each priced token, up to N daily closes from /v5/cryptocurrency/ohlcv/historical; ' +
  'peer_median = median close across all tokens priced on that date; ' +
  'a day is flagged when |token_close - peer_median| / peer_median > deviation_threshold_pct; ' +
  'a token with fewer than min_history_days closes is reported not-enough-history instead of scored';

export function describeFinding(finding: TokenIntegrityFinding): string {
  if (finding.status === 'not-enough-history') {
    return `${finding.symbol} (${finding.issuerName}) ${finding.days} day(s) of history: not enough history`;
  }
  const split =
    finding.deviationDays === 0
      ? ''
      : ` (${finding.weekdayDeviationDays} weekday, ${finding.weekendDeviationDays} weekend)`;
  return `${finding.symbol} (${finding.issuerName}) ${finding.days} day(s): ${finding.deviationDays} flagged day(s)${split}, max deviation ${(finding.maxDeviationPct * 100).toFixed(2)}%`;
}
