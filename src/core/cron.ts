import { CoinGecko } from './coingecko';
import type { Db } from './db';
import {
  collectLiquidity,
  collectPrices,
  collectReference,
  logForecasts,
  refreshUniverse,
  scoreForecasts,
} from './jobs';
import { AlphaVantage } from './reference';

export interface Env {
  DB: Db;
  CG_API_KEY: string;
  AV_API_KEY?: string;
}

// One tick every 30 minutes (systemd timer). Jobs run in order; one failing does not stop
// the rest.
export async function runTick(env: Env, nowMs: number) {
  const now = Math.floor(nowMs / 1000);
  const d = new Date(nowMs);
  const minute = d.getUTCMinutes();
  const hour = d.getUTCHours();
  const weekday = d.getUTCDay() >= 1 && d.getUTCDay() <= 5;
  const cg = new CoinGecko(env.CG_API_KEY);
  const db = env.DB;

  const run = async (task: string, fn: () => Promise<string>) => {
    let ok = 1;
    let detail: string;
    try {
      detail = await fn();
    } catch (e) {
      ok = 0;
      detail = e instanceof Error ? e.message : String(e);
    }
    console.log(`${task}: ${ok ? 'ok' : 'FAILED'} ${detail}`);
    await db
      .prepare('INSERT INTO runs (started_at, task, ok, detail) VALUES (?, ?, ?, ?)')
      .bind(now, task, ok, detail)
      .run();
  };

  const empty = !(await db.prepare('SELECT 1 FROM tokens LIMIT 1').first());
  if (empty || (hour === 0 && minute < 30)) {
    await run('universe', () => refreshUniverse(db, cg, now));
  }
  await run('prices', () => collectPrices(db, cg));
  if (minute < 30) await run('liquidity', () => collectLiquidity(db, cg, now));
  await run('forecast', () => logForecasts(db, now));
  // after the 16:00 ET close (20:00/21:00 UTC), once the daily bar is published
  if (env.AV_API_KEY && weekday && hour === 22 && minute >= 30) {
    const av = new AlphaVantage(env.AV_API_KEY);
    await run('reference', () => collectReference(db, av, now));
  }
  await run('score', () => scoreForecasts(db, now));
}
