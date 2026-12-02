import { describe, expect, it } from 'vitest';
import { bootstrapCI, metrics, minusMarket, summarize, type Sample } from '../src/core/backtest';

const s = (
  weekend: string,
  implied: number,
  real: number,
  extra: Partial<Sample> = {},
): Sample => ({
  weekend,
  token: 'tsla-x',
  issuer: 'xstocks-ecosystem',
  stock: 'tesla',
  slot: 'mon06',
  leadHours: 8.5,
  implied,
  real,
  ...extra,
});

describe('metrics', () => {
  it('computes correlation, MAE, no-gap MAE and direction hit rate', () => {
    const m = metrics([
      s('a', 0.01, 0.012),
      s('b', -0.02, -0.025),
      s('c', 0.005, 0.004),
      s('d', 0.03, -0.015),
    ]);
    expect(m.n).toBe(4);
    expect(m.weekends).toBe(4);
    expect(m.mae).toBeCloseTo((0.002 + 0.005 + 0.001 + 0.045) / 4);
    expect(m.maeZero).toBeCloseTo((0.012 + 0.025 + 0.004 + 0.015) / 4);
    // only |real| > 1%: a (hit), b (hit), d (miss)
    expect(m.hitN).toBe(3);
    expect(m.hit).toBeCloseTo(2 / 3);
    expect(m.corr).not.toBeNull();
  });
  it('returns null correlation for fewer than 3 samples or no variance', () => {
    expect(metrics([s('a', 0.01, 0.01), s('b', 0.02, 0.02)]).corr).toBeNull();
    expect(metrics([s('a', 0.01, 0.01), s('b', 0.01, 0.02), s('c', 0.01, 0.03)]).corr).toBeNull();
  });
  it('perfect agreement correlates at 1', () => {
    expect(
      metrics([s('a', 0.01, 0.01), s('b', 0.02, 0.02), s('c', -0.01, -0.01)]).corr,
    ).toBeCloseTo(1);
  });
});

describe('bootstrapCI', () => {
  const data = Array.from({ length: 12 }, (_, i) =>
    s(`w${i}`, (i - 6) / 100, (i - 6) / 100 + 0.003 * ((i % 3) - 1)),
  );
  it('is deterministic for a seed and brackets the point estimate', () => {
    const stat = (xs: Sample[]) => metrics(xs).corr;
    const a = bootstrapCI(data, stat, 300, 7)!;
    const b = bootstrapCI(data, stat, 300, 7)!;
    expect(a).toEqual(b);
    const point = stat(data)!;
    expect(a[0]).toBeLessThanOrEqual(point);
    expect(a[1]).toBeGreaterThanOrEqual(point);
  });
  it('resamples whole weekends, so two tokens of one weekend move together', () => {
    // every weekend has two identical samples; a cluster bootstrap keeps n even
    const paired = data.flatMap((x) => [x, { ...x, token: 'other' }]);
    const sizes = new Set<number>();
    bootstrapCI(paired, (xs) => (sizes.add(xs.length), metrics(xs).mae), 50, 3);
    for (const n of sizes) expect(n % 2).toBe(0);
  });
  it('returns null with fewer than 3 weekends', () => {
    expect(bootstrapCI([s('a', 0, 0), s('b', 0, 0)], (xs) => metrics(xs).mae)).toBeNull();
  });
});

describe('minusMarket', () => {
  it('subtracts the same weekend and slot SPY gaps and drops SPY itself', () => {
    const out = minusMarket([
      s('a', 0.03, 0.02),
      s('a', 0.01, 0.015, { stock: 'spdr-s-p-500-etf-trust', token: 'spy-x' }),
      s('b', 0.02, 0.02), // no market sample for b: dropped
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.implied).toBeCloseTo(0.02);
    expect(out[0]!.real).toBeCloseTo(0.005);
  });
});

describe('summarize', () => {
  it('groups by slot in lead-time order and by issuer', () => {
    const rows = [
      s('a', 0.01, 0.01, { slot: 'sun12', leadHours: 26.5 }),
      s('a', 0.01, 0.01),
      s('a', 0.01, 0.01, { issuer: 'ondo-tokenized-assets' }),
    ];
    const sum = summarize(rows, 50);
    expect(sum.slots.map((x) => x.slot)).toEqual(['sun12', 'mon06']);
    expect(sum.slots[0]!.leadHours).toBeCloseTo(26.5);
    expect(
      sum.issuers
        .filter((x) => x.slot === 'mon06')
        .map((x) => x.issuer)
        .sort(),
    ).toEqual(['ondo-tokenized-assets', 'xstocks-ecosystem']);
  });
});
