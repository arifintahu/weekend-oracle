// Reference bars job. Runs on the VPS, because Alpha Vantage throttles Cloudflare's shared IPs.
// Fetches daily bars for every symbol in the universe (22 calls, under the 25/day free limit)
// and upserts them into the deployed D1 database through the Cloudflare REST API.
//
// Env: AV_API_KEY, CLOUDFLARE_API_TOKEN (D1 edit), CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID
// Build: pnpm build:refs -> dist/refs.mjs (single file, no node_modules needed)
// Run:   node --env-file=refs.env dist/refs.mjs
import { AlphaVantage } from '../src/worker/reference';
import { UNIVERSE } from '../src/worker/universe';
import { refBarsUpsertSql } from './refs-sql';

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const token = env('CLOUDFLARE_API_TOKEN');
const url =
  `https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}` +
  `/d1/database/${env('D1_DATABASE_ID')}/query`;
const av = new AlphaVantage(env('AV_API_KEY'));
const now = Math.floor(Date.now() / 1000);

async function d1(sql: string) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sql }),
  });
  const body = (await res.json()) as { success: boolean; errors?: { message: string }[] };
  if (!res.ok || !body.success) {
    throw new Error(`D1 ${res.status}: ${body.errors?.map((e) => e.message).join('; ')}`);
  }
}

let failed = 0;
for (const { ref } of UNIVERSE) {
  try {
    const bars = await av.dailyBars(ref);
    const sql = refBarsUpsertSql(ref, bars, av.name, now);
    if (sql) await d1(sql);
    console.log(`${ref}: ${bars.length} bars, latest ${bars.at(-1)?.date ?? 'none'}`);
  } catch (e) {
    failed++;
    console.error(`${ref}: ${(e as Error).message}`);
  }
  await new Promise((r) => setTimeout(r, 1500)); // Alpha Vantage allows about 1 request/s
}
console.log(`done: ${UNIVERSE.length - failed}/${UNIVERSE.length} symbols`);
process.exitCode = failed ? 1 : 0;
