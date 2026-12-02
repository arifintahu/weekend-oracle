import type { Bar } from '../src/worker/calendar';

// Inline-literal upsert: one statement per symbol, so it is not capped by D1's 100 bound
// parameters. Every value is validated against a strict pattern before it is inlined.
export function refBarsUpsertSql(
  symbol: string,
  bars: Bar[],
  source: string,
  fetchedAt: number,
): string | null {
  if (!/^[A-Z][A-Z.]{0,9}$/.test(symbol)) throw new Error(`bad symbol ${symbol}`);
  if (!/^[a-z]+$/.test(source)) throw new Error(`bad source ${source}`);
  if (!Number.isInteger(fetchedAt)) throw new Error('bad fetchedAt');
  if (bars.length === 0) return null;
  const pos = (n: number) => {
    if (!Number.isFinite(n) || n <= 0) throw new Error(`bad price ${n} for ${symbol}`);
    return String(n);
  };
  const rows = bars.map((b) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) throw new Error(`bad date ${b.date}`);
    return `('${symbol}','${b.date}',${pos(b.open)},${pos(b.close)},'${source}',${fetchedAt})`;
  });
  return (
    'INSERT INTO ref_bars (symbol, date, open, close, source, fetched_at) VALUES ' +
    rows.join(',') +
    ' ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, close=excluded.close, ' +
    'source=excluded.source, fetched_at=excluded.fetched_at'
  );
}
