import { CoinGecko } from './coingecko';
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
  DB: D1Database;
  CG_API_KEY: string;
  ALPHAVANTAGE_API_KEY?: string;
}

// One tick every 30 minutes. Jobs run in order; one failing does not stop the rest.
export async function runTick(env: Env, scheduledMs: number) {
  const now = Math.floor(scheduledMs / 1000);
  const minute = new Date(scheduledMs).getUTCMinutes();
  const hour = new Date(scheduledMs).getUTCHours();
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
      console.error(`${task} failed: ${detail}`);
    }
    await db
      .prepare('INSERT INTO runs (started_at, task, ok, detail) VALUES (?, ?, ?, ?)')
      .bind(now, task, ok, detail)
      .run();
  };

  const empty = !(await db.prepare('SELECT 1 FROM tokens LIMIT 1').first());
  // daily refresh on the :30 tick, which skips liquidity, to stay under 50 subrequests
  if (empty || (hour === 0 && minute >= 30))
    await run('universe', () => refreshUniverse(db, cg, now));
  await run('prices', () => collectPrices(db, cg));
  if (minute < 30) await run('liquidity', () => collectLiquidity(db, cg, now));
  await run('forecast', () => logForecasts(db, now));
  if (env.ALPHAVANTAGE_API_KEY) {
    const ref = new AlphaVantage(env.ALPHAVANTAGE_API_KEY);
    await run('reference', () => collectReference(db, ref, now));
  }
  await run('score', () => scoreForecasts(db, now));
}
