// HTTP API. Public routes serve derived aggregates only, never raw CoinGecko responses.
import { createServer } from 'node:http';
import { backtestView, liveView } from '../core/views';
import { db } from './env';

const DB = db();
const PORT = Number(process.env.PORT ?? 8797);
const HOST = process.env.HOST ?? '127.0.0.1';

// Each route is computed at most once per TTL, however many visitors there are.
function cached(ttlMs: number, compute: () => Promise<unknown>) {
  let hit: { at: number; body: string } | null = null;
  let pending: Promise<string> | null = null;
  return async (): Promise<string> => {
    if (hit && Date.now() - hit.at < ttlMs) return hit.body;
    pending ??= compute()
      .then((v) => {
        hit = { at: Date.now(), body: JSON.stringify(v) };
        return hit.body;
      })
      .finally(() => (pending = null));
    return pending;
  };
}

const ATTRIBUTION = 'Data by CoinGecko API';

const routes: Record<string, { ttl: number; get: () => Promise<string> }> = {
  '/api/status': {
    ttl: 60,
    get: cached(60_000, async () => ({
      counts: await DB.prepare(
        `SELECT (SELECT COUNT(*) FROM tokens) AS tokens, (SELECT COUNT(*) FROM prices) AS price_points,
                (SELECT COUNT(*) FROM ref_bars) AS ref_bars, (SELECT COUNT(*) FROM forecasts) AS forecasts,
                (SELECT COUNT(*) FROM scores) AS scored`,
      ).first(),
      recent_runs: (
        await DB.prepare(
          `SELECT datetime(started_at, 'unixepoch') AS at, task, ok, detail FROM runs
           ORDER BY id DESC LIMIT 12`,
        ).all()
      ).results,
      attribution: ATTRIBUTION,
    })),
  },
  '/api/live': {
    ttl: 60,
    get: cached(60_000, async () => ({
      ...(await liveView(DB, Math.floor(Date.now() / 1000))),
      attribution: ATTRIBUTION,
    })),
  },
  '/api/backtest': {
    ttl: 3600,
    get: cached(3_600_000, async () => ({ ...(await backtestView(DB)), attribution: ATTRIBUTION })),
  },
};

createServer(async (req, res) => {
  try {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const route = req.method === 'GET' ? routes[path] : undefined;
    if (route) {
      const body = await route.get();
      res.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': `public, max-age=${route.ttl}`,
      });
      res.end(body);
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
