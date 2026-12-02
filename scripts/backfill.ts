// One-off 90-day backfill, run from a dev machine (the Worker free plan has a 10 ms CPU limit).
// Writes data/backfill.sql and applies it with wrangler.
//   pnpm backfill            -> local D1
//   pnpm backfill --remote   -> deployed D1
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CoinGecko } from '../src/worker/coingecko';
import { AlphaVantage } from '../src/worker/reference';
import { UNIVERSE } from '../src/worker/universe';

process.loadEnvFile('.env');
const remote = process.argv.includes('--remote');
const cg = new CoinGecko(process.env.CG_API_KEY ?? '');
const now = Math.floor(Date.now() / 1000);

const q = (v: unknown) =>
  v === null || v === undefined
    ? 'NULL'
    : typeof v === 'number'
      ? String(v)
      : `'${String(v).replaceAll("'", "''")}'`;

const sql: string[] = [];
function insert(head: string, rows: unknown[][], tail = '') {
  for (let i = 0; i < rows.length; i += 500) {
    const values = rows
      .slice(i, i + 500)
      .map((r) => `(${r.map(q).join(',')})`)
      .join(',\n');
    sql.push(`${head} VALUES\n${values}\n${tail};`);
  }
}

const stocks: unknown[][] = [];
const tokens: unknown[][] = [];
const prices: unknown[][] = [];
for (const { rwa, ref } of UNIVERSE) {
  const r = await cg.rwa(rwa);
  stocks.push([r.id, r.symbol, r.name, r.assetType, ref, now]);
  for (const t of r.tokens) {
    tokens.push([t.id, r.id, t.issuer, t.mint, t.symbol, t.name]);
    const pts = await cg.hourly(t.id, 90);
    for (const [ts, p] of pts) prices.push([t.id, ts, p]);
    console.log(`${t.id}: ${pts.length} hourly points`);
  }
}
insert(
  'INSERT INTO stocks (id, symbol, name, asset_type, ref_symbol, updated_at)',
  stocks,
  'ON CONFLICT(id) DO UPDATE SET ref_symbol=excluded.ref_symbol, updated_at=excluded.updated_at',
);
insert(
  'INSERT INTO tokens (id, stock_id, issuer, mint, symbol, name)',
  tokens,
  'ON CONFLICT(id) DO NOTHING',
);
insert('INSERT OR IGNORE INTO prices (token_id, ts, price)', prices);

// Reference bars: 22 symbols fits the 25/day Alpha Vantage free limit only once per day.
const avKey = process.env.ALPHAVANTAGE_API_KEY;
if (avKey) {
  const av = new AlphaVantage(avKey);
  const bars: unknown[][] = [];
  for (const { ref } of UNIVERSE) {
    try {
      for (const b of await av.dailyBars(ref))
        bars.push([ref, b.date, b.open, b.close, av.name, now]);
      console.log(`${ref}: reference bars ok`);
    } catch (e) {
      console.warn(`${ref}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 1500)); // stay under the per-second limit
  }
  insert(
    'INSERT INTO ref_bars (symbol, date, open, close, source, fetched_at)',
    bars,
    'ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, close=excluded.close',
  );
} else {
  console.warn('ALPHAVANTAGE_API_KEY not set: skipping reference bars');
}

mkdirSync('data', { recursive: true });
writeFileSync('data/backfill.sql', sql.join('\n'));
console.log(
  `${stocks.length} stocks, ${tokens.length} tokens, ${prices.length} prices, ${cg.calls} CoinGecko calls`,
);
execFileSync(
  process.execPath,
  [
    'node_modules/wrangler/bin/wrangler.js',
    'd1',
    'execute',
    'weekend-oracle',
    remote ? '--remote' : '--local',
    '--file',
    'data/backfill.sql',
    '--yes',
  ],
  { stdio: 'inherit' },
);
