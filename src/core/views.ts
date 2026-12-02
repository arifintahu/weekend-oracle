// Read models for the API: derived numbers only (gaps, scores, labels), never raw prices.
import { addDays, pairsFromBars, weekday, weekendForMonday, type Weekend } from './calendar';
import { summarize, SPY_STOCK, type Sample, type Summary } from './backtest';
import type { Db } from './db';
import { confidence, SLOTS, slotTimes, type Confidence, type Slot } from './forecast';
import { impliedGap, priceAt, realGap } from './gap';

interface TokenRow {
  id: string;
  stock_id: string;
  issuer: string;
  symbol: string;
  name: string;
  stock_name: string;
  ref_symbol: string;
}

const tokenRows = async (db: Db) =>
  (
    await db
      .prepare(
        `SELECT t.id, t.stock_id, t.issuer, t.symbol, t.name, s.name AS stock_name, s.ref_symbol
         FROM tokens t JOIN stocks s ON s.id = t.stock_id ORDER BY t.id`,
      )
      .all<TokenRow>()
  ).results;

async function series(db: Db, from: number, to: number) {
  const rows = (
    await db
      .prepare('SELECT token_id, ts, price FROM prices WHERE ts BETWEEN ? AND ? ORDER BY ts')
      .bind(from, to)
      .all<{ token_id: string; ts: number; price: number }>()
  ).results;
  const out = new Map<string, [number, number][]>();
  for (const r of rows) {
    const s = out.get(r.token_id) ?? [];
    s.push([r.ts, r.price]);
    out.set(r.token_id, s);
  }
  return out;
}

// Real gaps per (ref symbol, Monday) from consecutive Friday/Monday reference bars.
async function realGaps(db: Db) {
  const bars = (
    await db
      .prepare('SELECT symbol, date, open, close FROM ref_bars ORDER BY symbol, date')
      .all<{ symbol: string; date: string; open: number; close: number }>()
  ).results;
  const out = new Map<string, number>();
  for (const [symbol, bs] of Map.groupBy(bars, (b) => b.symbol)) {
    for (const p of pairsFromBars(bs)) {
      out.set(`${symbol}|${p.monday.date}`, realGap(p.monday.open, p.friday.close));
    }
  }
  return out;
}

export async function loadSamples(db: Db): Promise<Sample[]> {
  const real = await realGaps(db);
  const mondays = [...new Set([...real.keys()].map((k) => k.split('|')[1]!))].sort();
  const weekends = mondays.map((m) => weekendForMonday(m)).filter((w): w is Weekend => !!w);
  if (weekends.length === 0) return [];
  const prices = await series(db, weekends[0]!.fridayClose - 3 * 3600, weekends.at(-1)!.mondayOpen);
  const samples: Sample[] = [];
  for (const t of await tokenRows(db)) {
    const s = prices.get(t.id);
    if (!s) continue;
    for (const w of weekends) {
      const r = real.get(`${t.ref_symbol}|${w.monday}`);
      const fri = priceAt(s, w.fridayClose);
      if (r === undefined || !fri) continue;
      const times = slotTimes(w);
      for (const slot of SLOTS) {
        const p = priceAt(s, times[slot]);
        if (!p) continue;
        samples.push({
          weekend: w.monday,
          token: t.id,
          issuer: t.issuer,
          stock: t.stock_id,
          slot,
          leadHours: (w.mondayOpen - times[slot]) / 3600,
          implied: impliedGap(p, fri),
          real: r,
        });
      }
    }
  }
  return samples;
}

export interface BacktestView {
  weekends: { count: number; first: string | null; last: string | null };
  samples: number;
  summary: Summary;
}

export async function backtestView(db: Db): Promise<BacktestView> {
  const samples = await loadSamples(db);
  const mondays = [...new Set(samples.map((s) => s.weekend))].sort();
  return {
    weekends: { count: mondays.length, first: mondays[0] ?? null, last: mondays.at(-1) ?? null },
    samples: samples.length,
    summary: summarize(samples),
  };
}

// The weekend in progress, or else the most recent one before it.
export function liveWeekend(now: number): { weekend: Weekend; inProgress: boolean } {
  let monday = new Date(now * 1000).toISOString().slice(0, 10);
  while (weekday(monday) !== 1) monday = addDays(monday, 1);
  for (let i = 0; i < 8; i++, monday = addDays(monday, -7)) {
    const w = weekendForMonday(monday);
    if (!w || now < w.fridayClose) continue;
    return { weekend: w, inProgress: now < w.mondayOpen };
  }
  throw new Error('no weekend found in the last 8 weeks');
}

export interface LiveToken {
  token: string;
  symbol: string;
  name: string;
  stock: string;
  stockName: string;
  issuer: string;
  implied: number | null;
  real: number | null;
  depthUsd: number | null;
  confidence: Confidence | null;
}

export interface LiveView {
  now: number;
  inProgress: boolean;
  weekend: Weekend;
  next: Weekend | null; // the weekend after a finished one (skips holiday weeks)
  readAt: number; // time the implied gaps were read
  checkpoints: { slot: Slot; at: number; logged: boolean }[];
  tokens: LiveToken[];
  tape: { token: string; points: [number, number][] } | null; // SPY implied gap over the weekend
}

export async function liveView(db: Db, now: number): Promise<LiveView> {
  const { weekend: w, inProgress } = liveWeekend(now);
  const times = slotTimes(w);
  // finished weekend: show the last weekend-only read (Mon 06:00) next to the real gap
  const readAt = inProgress ? now : times.mon06;
  const prices = await series(db, w.fridayClose - 3 * 3600, Math.min(now, w.mondayOpen));
  const real = inProgress ? new Map<string, number>() : await realGaps(db);
  const depth = new Map(
    (
      await db
        .prepare(
          `SELECT token_id, depth_usd FROM liquidity l
           WHERE ts = (SELECT MAX(ts) FROM liquidity WHERE token_id = l.token_id)`,
        )
        .all<{ token_id: string; depth_usd: number | null }>()
    ).results.map((r) => [r.token_id, r.depth_usd]),
  );
  const logged = new Set(
    (
      await db
        .prepare('SELECT DISTINCT slot FROM forecasts WHERE monday = ?')
        .bind(w.monday)
        .all<{ slot: Slot }>()
    ).results.map((r) => r.slot),
  );

  const rows = await tokenRows(db);
  const tokens: LiveToken[] = rows.map((t) => {
    const s = prices.get(t.id) ?? [];
    const fri = priceAt(s, w.fridayClose);
    const at = priceAt(s, readAt, inProgress ? 2 * 3600 : 3 * 3600);
    const implied = fri && at ? impliedGap(at, fri) : null;
    const last = s.filter(([ts]) => ts <= readAt).at(-1);
    const d = depth.get(t.id) ?? null;
    return {
      token: t.id,
      symbol: t.symbol.toUpperCase(),
      name: t.name,
      stock: t.stock_id,
      stockName: t.stock_name,
      issuer: t.issuer,
      implied,
      real: real.get(`${t.ref_symbol}|${w.monday}`) ?? null,
      depthUsd: d,
      confidence:
        implied === null || !last
          ? null
          : confidence({
              depthUsd: d,
              leadMinutes: Math.round((w.mondayOpen - readAt) / 60),
              priceAgeSec: readAt - last[0],
            }),
    };
  });

  // tape: the deepest SPY token's implied gap through the weekend
  const spy = tokens
    .filter((t) => t.stock === SPY_STOCK)
    .sort((a, b) => (b.depthUsd ?? 0) - (a.depthUsd ?? 0))[0];
  let tape: LiveView['tape'] = null;
  const spySeries = spy ? prices.get(spy.token) : undefined;
  const spyFri = spySeries ? priceAt(spySeries, w.fridayClose) : null;
  if (spy && spySeries && spyFri) {
    tape = {
      token: spy.symbol,
      points: spySeries
        .filter(([ts]) => ts >= w.fridayClose && ts <= w.mondayOpen)
        .map(([ts, p]) => [ts, impliedGap(p, spyFri)] as [number, number]),
    };
  }

  let next: Weekend | null = null;
  for (let i = 1; !inProgress && !next && i <= 3; i++)
    next = weekendForMonday(addDays(w.monday, 7 * i));

  return {
    now,
    inProgress,
    weekend: w,
    next,
    readAt,
    checkpoints: SLOTS.map((slot) => ({ slot, at: times[slot], logged: logged.has(slot) })),
    tokens,
    tape,
  };
}
