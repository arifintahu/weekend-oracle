import { describe, expect, it } from 'vitest';
import { refBarsUpsertSql } from '../scripts/refs-sql';

const bar = { date: '2026-12-04', open: 100.5, close: 101.25 };

describe('refBarsUpsertSql', () => {
  it('builds one multi-row upsert', () => {
    const sql = refBarsUpsertSql('BRK.B', [bar, { ...bar, date: '2026-12-07' }], 'alphavantage', 1);
    expect(sql).toBe(
      'INSERT INTO ref_bars (symbol, date, open, close, source, fetched_at) VALUES ' +
        "('BRK.B','2026-12-04',100.5,101.25,'alphavantage',1)," +
        "('BRK.B','2026-12-07',100.5,101.25,'alphavantage',1) " +
        'ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, close=excluded.close, ' +
        'source=excluded.source, fetched_at=excluded.fetched_at',
    );
  });
  it('returns null for no bars', () => {
    expect(refBarsUpsertSql('SPY', [], 'alphavantage', 1)).toBeNull();
  });
  it('rejects values that are not plain symbols, dates or positive numbers', () => {
    expect(() => refBarsUpsertSql("SPY'; DROP", [bar], 'alphavantage', 1)).toThrow();
    expect(() =>
      refBarsUpsertSql('SPY', [{ ...bar, date: "2026-12-04'" }], 'alphavantage', 1),
    ).toThrow();
    expect(() =>
      refBarsUpsertSql('SPY', [{ ...bar, open: Number.NaN }], 'alphavantage', 1),
    ).toThrow();
    expect(() => refBarsUpsertSql('SPY', [{ ...bar, close: -1 }], 'alphavantage', 1)).toThrow();
    expect(() => refBarsUpsertSql('SPY', [bar], "x'", 1)).toThrow();
  });
});
