// One-off 90-day backfill into SQLite: universe, hourly token prices, and with --refs the
// reference bars (22 Alpha Vantage calls, so at most once a day on the free tier).
import { CoinGecko } from '../core/coingecko';
import { insertMany } from '../core/db';
import { collectReference, refreshUniverse } from '../core/jobs';
import { AlphaVantage } from '../core/reference';
import { db, requireEnv } from './env';

const DB = db();
const cg = new CoinGecko(requireEnv('CG_API_KEY'));
const now = Math.floor(Date.now() / 1000);

console.log(await refreshUniverse(DB, cg, now));
const tokens = (await DB.prepare('SELECT id FROM tokens ORDER BY id').all<{ id: string }>())
  .results;
let points = 0;
for (const { id } of tokens) {
  const pts = await cg.hourly(id, 90);
  points += await insertMany(
    DB,
    'INSERT OR IGNORE INTO prices (token_id, ts, price)',
    pts.map(([ts, p]) => [id, ts, p]),
  );
  console.log(`${id}: ${pts.length} hourly points`);
}
console.log(`${tokens.length} tokens, ${points} price points, ${cg.calls} CoinGecko calls`);

if (process.argv.includes('--refs')) {
  console.log(await collectReference(DB, new AlphaVantage(requireEnv('AV_API_KEY')), now));
}
