// HTTP API. Public routes serve derived aggregates only, never raw CoinGecko responses.
import { createServer } from 'node:http';
import { db } from './env';

const DB = db();
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';

let statusCache: { at: number; body: string } | null = null;

async function status(): Promise<string> {
  if (statusCache && Date.now() - statusCache.at < 60_000) return statusCache.body;
  const counts = await DB.prepare(
    `SELECT (SELECT COUNT(*) FROM tokens) AS tokens, (SELECT COUNT(*) FROM prices) AS price_points,
            (SELECT COUNT(*) FROM ref_bars) AS ref_bars, (SELECT COUNT(*) FROM forecasts) AS forecasts,
            (SELECT COUNT(*) FROM scores) AS scored`,
  ).first();
  const runs = await DB.prepare(
    `SELECT datetime(started_at, 'unixepoch') AS at, task, ok, detail FROM runs
     ORDER BY id DESC LIMIT 12`,
  ).all();
  const body = JSON.stringify({
    counts,
    recent_runs: runs.results,
    attribution: 'Data by CoinGecko API',
  });
  statusCache = { at: Date.now(), body };
  return body;
}

createServer(async (req, res) => {
  try {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (req.method === 'GET' && path === '/api/status') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=60' });
      res.end(await status());
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('Internal error');
  }
}).listen(PORT, HOST, () => console.log(`listening on http://${HOST}:${PORT}`));
