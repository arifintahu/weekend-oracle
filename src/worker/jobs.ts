// Collector, forecast logger and scorer. Each job reads/writes D1 and is called from cron.ts.

import {
  isTradingDay,
  mondayNear,
  pairsFromBars,
  sessionClose,
  weekendForMonday,
} from './calendar';
import type { CoinGecko } from './coingecko';
import { insertMany } from './db';
import { confidence, dueSlots, type Slot } from './forecast';
import { impliedGap, priceAt, realGap } from './gap';
import type { ReferenceSource } from './reference';
import { scoreForecast } from './score';
import { UNIVERSE } from './universe';

interface TokenRow {
  id: string;
  stock_id: string;
  mint: string;
}

const tokens = async (db: D1Database) =>
  (await db.prepare('SELECT id, stock_id, mint FROM tokens').all<TokenRow>()).results;

export async function refreshUniverse(db: D1Database, cg: CoinGecko, now: number) {
  const stocks: unknown[][] = [];
  const toks: unknown[][] = [];
  for (const { rwa, ref } of UNIVERSE) {
    const r = await cg.rwa(rwa);
    stocks.push([r.id, r.symbol, r.name, r.assetType, ref, now]);
    for (const t of r.tokens) toks.push([t.id, r.id, t.issuer, t.mint, t.symbol, t.name]);
  }
  await insertMany(
    db,
    'INSERT INTO stocks (id, symbol, name, asset_type, ref_symbol, updated_at)',
    stocks,
    `ON CONFLICT(id) DO UPDATE SET symbol=excluded.symbol, name=excluded.name,
       asset_type=excluded.asset_type, ref_symbol=excluded.ref_symbol, updated_at=excluded.updated_at`,
  );
  await insertMany(
    db,
    'INSERT INTO tokens (id, stock_id, issuer, mint, symbol, name)',
    toks,
    `ON CONFLICT(id) DO UPDATE SET stock_id=excluded.stock_id, issuer=excluded.issuer,
       mint=excluded.mint, symbol=excluded.symbol, name=excluded.name`,
  );
  return `${stocks.length} stocks, ${toks.length} tokens`;
}

export async function collectPrices(db: D1Database, cg: CoinGecko) {
  const ids = (await tokens(db)).map((t) => t.id);
  if (ids.length === 0) return 'no tokens';
  const prices = await cg.prices(ids);
  await insertMany(
    db,
    'INSERT OR IGNORE INTO prices (token_id, ts, price)',
    [...prices].map(([id, p]) => [id, p.ts, p.price]),
  );
  return `${prices.size}/${ids.length} prices`;
}

export async function collectLiquidity(db: D1Database, cg: CoinGecko, now: number) {
  const rows = await tokens(db);
  if (rows.length === 0) return 'no tokens';
  const pools = new Map((await cg.poolStats(rows.map((t) => t.mint))).map((p) => [p.mint, p]));
  const depth = new Map<string, number>();
  for (const [stock, ts] of Map.groupBy(rows, (t) => t.stock_id)) {
    for (const [mint, usd] of await cg.depth(
      stock,
      ts.map((t) => t.mint),
    ))
      depth.set(mint, usd);
  }
  await insertMany(
    db,
    'INSERT OR IGNORE INTO liquidity (token_id, ts, reserve_usd, volume_24h_usd, depth_usd)',
    rows.map((t) => {
      const p = pools.get(t.mint);
      return [t.id, now, p?.reserveUsd ?? null, p?.volume24hUsd ?? null, depth.get(t.mint) ?? null];
    }),
  );
  return `${rows.length} tokens, ${depth.size} with depth`;
}

export async function logForecasts(db: D1Database, now: number) {
  const monday = mondayNear(now);
  const w = monday ? weekendForMonday(monday) : null;
  if (!w) return 'no weekend';
  const logged = new Set(
    (
      await db
        .prepare('SELECT DISTINCT slot FROM forecasts WHERE monday = ?')
        .bind(w.monday)
        .all<{ slot: Slot }>()
    ).results.map((r) => r.slot),
  );
  const due = dueSlots(w, now, logged);
  if (due.length === 0) return 'nothing due';

  const pts = (
    await db
      .prepare('SELECT token_id, ts, price FROM prices WHERE ts BETWEEN ? AND ? ORDER BY ts')
      .bind(w.fridayClose - 3 * 3600, now)
      .all<{ token_id: string; ts: number; price: number }>()
  ).results;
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

  const rows: unknown[][] = [];
  for (const [tokenId, ps] of Map.groupBy(pts, (p) => p.token_id)) {
    const s = ps.map((p) => [p.ts, p.price] as const);
    const fri = priceAt(s, w.fridayClose);
    const last = s.at(-1);
    if (!fri || !last) continue;
    const priceAgeSec = now - last[0];
    if (priceAgeSec > 2 * 3600) continue; // no live price: do not forecast
    const leadMinutes = Math.round((w.mondayOpen - now) / 60);
    const d = depth.get(tokenId) ?? null;
    const conf = confidence({ depthUsd: d, leadMinutes, priceAgeSec });
    const gap = impliedGap(last[1], fri);
    for (const slot of due) {
      rows.push([w.monday, slot, tokenId, now, leadMinutes, last[1], fri, gap, d, conf]);
    }
  }
  await insertMany(
    db,
    `INSERT OR IGNORE INTO forecasts (monday, slot, token_id, created_at, lead_minutes, price_now,
       price_at_friday_close, implied_gap, depth_usd, confidence)`,
    rows,
  );
  return `${due.join(',')}: ${rows.length} forecasts`;
}

// Most recent trading day whose session closed at least an hour before `now`.
export function lastCompletedSession(now: number): string {
  for (let d = 0; d < 10; d++) {
    const ymd = new Date((now - d * 86400) * 1000).toISOString().slice(0, 10);
    const close = isTradingDay(ymd) ? sessionClose(ymd) : null;
    if (close !== null && close + 3600 <= now) return ymd;
  }
  throw new Error('no completed session in 10 days');
}

async function takeBudget(db: D1Database, provider: string, now: number, limit: number) {
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  const r = await db
    .prepare(
      `INSERT INTO api_budget (provider, day, calls) VALUES (?1, ?2, 1)
       ON CONFLICT(provider, day) DO UPDATE SET calls = calls + 1 WHERE calls < ?3
       RETURNING calls`,
    )
    .bind(provider, day, limit)
    .first<{ calls: number }>();
  return r !== null;
}

// Fetch bars for the symbols that are furthest behind, within the provider's daily budget.
export async function collectReference(
  db: D1Database,
  ref: ReferenceSource,
  now: number,
  opts = { perTick: 3, perDay: 24 },
) {
  const want = lastCompletedSession(now);
  const behind = (
    await db
      .prepare(
        `SELECT s.ref_symbol AS symbol, MAX(b.date) AS latest FROM stocks s
         LEFT JOIN ref_bars b ON b.symbol = s.ref_symbol
         GROUP BY s.ref_symbol HAVING latest IS NULL OR latest < ? ORDER BY latest LIMIT ?`,
      )
      .bind(want, opts.perTick)
      .all<{ symbol: string }>()
  ).results;
  const done: string[] = [];
  for (const { symbol } of behind) {
    if (!(await takeBudget(db, ref.name, now, opts.perDay))) break;
    const bars = await ref.dailyBars(symbol);
    await insertMany(
      db,
      'INSERT INTO ref_bars (symbol, date, open, close, source, fetched_at)',
      bars.map((b) => [symbol, b.date, b.open, b.close, ref.name, now]),
      `ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, close=excluded.close,
         source=excluded.source, fetched_at=excluded.fetched_at`,
    );
    done.push(symbol);
  }
  return `want ${want}; fetched ${done.join(',') || 'none'}`;
}

export async function scoreForecasts(db: D1Database, now: number) {
  const open = (
    await db
      .prepare(
        `SELECT f.id, f.monday, f.implied_gap, s.ref_symbol FROM forecasts f
         JOIN tokens t ON t.id = f.token_id JOIN stocks s ON s.id = t.stock_id
         LEFT JOIN scores sc ON sc.forecast_id = f.id
         WHERE sc.forecast_id IS NULL`,
      )
      .all<{ id: number; monday: string; implied_gap: number; ref_symbol: string }>()
  ).results;
  if (open.length === 0) return 'nothing to score';

  // reference bars for every (symbol, weekend) that has open forecasts, in one query
  const mondays = [...new Set(open.map((f) => f.monday))];
  const dates = mondays.flatMap((m) => {
    const w = weekendForMonday(m);
    return w ? [w.friday, w.monday] : [];
  });
  const bars = (
    await db
      .prepare(
        `SELECT symbol, date, open, close, source FROM ref_bars
         WHERE date IN (${dates.map(() => '?').join(',')})`,
      )
      .bind(...dates)
      .all<{ symbol: string; date: string; open: number; close: number; source: string }>()
  ).results;
  const real = new Map<string, { gap: number; source: string }>();
  for (const [symbol, bs] of Map.groupBy(bars, (b) => b.symbol)) {
    for (const p of pairsFromBars(bs)) {
      real.set(`${symbol}|${p.monday.date}`, {
        gap: realGap(p.monday.open, p.friday.close),
        source: p.monday.source,
      });
    }
  }

  const rows: unknown[][] = [];
  for (const f of open) {
    const r = real.get(`${f.ref_symbol}|${f.monday}`);
    if (!r) continue;
    const s = scoreForecast(f.implied_gap, r.gap);
    const hit = s.directionHit === null ? null : s.directionHit ? 1 : 0;
    rows.push([f.id, r.gap, s.error, s.absError, hit, r.source, now]);
  }
  await insertMany(
    db,
    `INSERT OR IGNORE INTO scores (forecast_id, real_gap, error, abs_error, direction_hit,
       ref_source, scored_at)`,
    rows,
  );
  return `${rows.length}/${open.length} scored`;
}
