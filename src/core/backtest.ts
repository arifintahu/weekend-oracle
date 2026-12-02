// Backtest statistics. A sample is one token on one weekend read at one slot.
// Samples from one weekend are correlated (the whole market moves together), so intervals
// resample whole weekends, never single samples.
import { SLOTS, type Slot } from './forecast';

export const SPY_STOCK = 'spdr-s-p-500-etf-trust';

export interface Sample {
  weekend: string; // Monday date
  token: string;
  issuer: string;
  stock: string;
  slot: Slot;
  leadHours: number;
  implied: number;
  real: number;
}

export interface Metrics {
  n: number;
  weekends: number;
  corr: number | null;
  mae: number;
  maeZero: number; // error of assuming no gap
  hit: number | null; // direction right, among |real| > 1%
  hitN: number;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function pearson(x: number[], y: number[]): number | null {
  if (x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

export function metrics(s: Sample[]): Metrics {
  const big = s.filter((x) => Math.abs(x.real) > 0.01);
  return {
    n: s.length,
    weekends: new Set(s.map((x) => x.weekend)).size,
    corr: pearson(
      s.map((x) => x.implied),
      s.map((x) => x.real),
    ),
    mae: s.length ? mean(s.map((x) => Math.abs(x.implied - x.real))) : 0,
    maeZero: s.length ? mean(s.map((x) => Math.abs(x.real))) : 0,
    hit: big.length ? big.filter((x) => x.implied > 0 === x.real > 0).length / big.length : null,
    hitN: big.length,
  };
}

// Small seeded PRNG (mulberry32) so intervals are reproducible.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 95% percentile interval, resampling whole weekends with replacement.
export function bootstrapCI(
  s: Sample[],
  stat: (xs: Sample[]) => number | null,
  B = 1000,
  seed = 1,
): [number, number] | null {
  const byWeekend = [...Map.groupBy(s, (x) => x.weekend).values()];
  if (byWeekend.length < 3) return null;
  const next = rng(seed);
  const vals: number[] = [];
  for (let b = 0; b < B; b++) {
    const draw: Sample[] = [];
    for (let i = 0; i < byWeekend.length; i++) {
      draw.push(...byWeekend[Math.floor(next() * byWeekend.length)]!);
    }
    const v = stat(draw);
    if (v !== null && Number.isFinite(v)) vals.push(v);
  }
  if (vals.length < B / 2) return null;
  vals.sort((a, b) => a - b);
  const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))]!;
  return [q(0.025), q(0.975)];
}

// Take the market out: subtract SPY's gaps (same weekend and slot) from each stock's gaps.
export function minusMarket(s: Sample[]): Sample[] {
  const market = new Map<string, { implied: number; real: number }>();
  for (const [key, xs] of Map.groupBy(
    s.filter((x) => x.stock === SPY_STOCK),
    (x) => `${x.weekend}|${x.slot}`,
  )) {
    market.set(key, { implied: mean(xs.map((x) => x.implied)), real: xs[0]!.real });
  }
  const out: Sample[] = [];
  for (const x of s) {
    if (x.stock === SPY_STOCK) continue;
    const m = market.get(`${x.weekend}|${x.slot}`);
    if (m) out.push({ ...x, implied: x.implied - m.implied, real: x.real - m.real });
  }
  return out;
}

export interface WithCI extends Metrics {
  corrCI: [number, number] | null;
  hitCI: [number, number] | null;
}

function withCI(s: Sample[], B: number): WithCI {
  return {
    ...metrics(s),
    corrCI: bootstrapCI(s, (xs) => metrics(xs).corr, B),
    hitCI: bootstrapCI(s, (xs) => metrics(xs).hit, B),
  };
}

export interface Summary {
  slots: { slot: Slot; leadHours: number; raw: WithCI; minusMarket: WithCI }[];
  issuers: { issuer: string; slot: Slot; raw: WithCI }[];
  tokens: { token: string; stock: string; issuer: string; raw: Metrics }[]; // at mon06
}

export function summarize(samples: Sample[], B = 1000): Summary {
  const mm = minusMarket(samples);
  const slots = SLOTS.flatMap((slot) => {
    const xs = samples.filter((x) => x.slot === slot);
    if (xs.length === 0) return [];
    return [
      {
        slot,
        leadHours: mean(xs.map((x) => x.leadHours)),
        raw: withCI(xs, B),
        minusMarket: withCI(
          mm.filter((x) => x.slot === slot),
          B,
        ),
      },
    ];
  });
  const issuers = [...Map.groupBy(samples, (x) => `${x.issuer}|${x.slot}`)].map(([key, xs]) => {
    const [issuer, slot] = key.split('|') as [string, Slot];
    return { issuer, slot, raw: withCI(xs, B) };
  });
  const tokens = [
    ...Map.groupBy(
      samples.filter((x) => x.slot === 'mon06'),
      (x) => x.token,
    ),
  ].map(([token, xs]) => ({
    token,
    stock: xs[0]!.stock,
    issuer: xs[0]!.issuer,
    raw: metrics(xs),
  }));
  return { slots, issuers, tokens };
}
