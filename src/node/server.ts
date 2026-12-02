// HTTP API. Public routes serve derived aggregates only, never raw CoinGecko responses.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { CoinGecko } from '../core/coingecko';
import { scorecardView } from '../core/scorecard';
import { backtestView, liveView, type LiveView } from '../core/views';
import { isSolanaAddress, matchHoldings, type WalletMatch } from '../core/wallet';
import { db, requireEnv } from './env';
import { limiter, ttlCache } from './limit';

const DB = db();
const CG = new CoinGecko(requireEnv('CG_API_KEY'));
const PORT = Number(process.env.PORT ?? 8797);
const HOST = process.env.HOST ?? '127.0.0.1';
const ATTRIBUTION = 'Data by CoinGecko API';

// Each view is computed at most once per TTL, however many visitors there are.
function cached<T>(ttlMs: number, compute: () => Promise<T>) {
  let hit: { at: number; value: T } | null = null;
  let pending: Promise<T> | null = null;
  return async (): Promise<T> => {
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    pending ??= compute()
      .then((value) => (hit = { at: Date.now(), value }).value)
      .finally(() => (pending = null));
    return pending;
  };
}

const live = cached<LiveView>(60_000, () => liveView(DB, Math.floor(Date.now() / 1000)));

const routes: Record<string, { ttl: number; get: () => Promise<unknown> }> = {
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
    })),
  },
  '/api/live': { ttl: 60, get: live },
  '/api/backtest': { ttl: 3600, get: cached(3_600_000, () => backtestView(DB)) },
  '/api/scorecard': { ttl: 60, get: cached(60_000, () => scorecardView(DB)) },
};

// Wallet lookups spend a CoinGecko call each: cache per address, limit per IP and overall.
const allowWallet = limiter({ perIpPerMinute: 6, globalPerHour: 300 });
const walletCache = ttlCache<WalletMatch & { weekend: LiveView['weekend']; inProgress: boolean }>(
  5 * 60_000,
);

async function wallet(address: string, ip: string): Promise<[number, unknown]> {
  if (!isSolanaAddress(address)) return [400, { error: 'Not a valid Solana address.' }];
  const hit = walletCache.get(address);
  if (hit) return [200, hit];
  if (!allowWallet(ip)) return [429, { error: 'Too many lookups. Try again in a minute.' }];
  let balances;
  try {
    balances = await CG.walletBalances(address);
  } catch (e) {
    const status = (e as Error).message.includes(' 400 ') ? 400 : 502;
    return status === 400
      ? [400, { error: 'Not a valid Solana address.' }]
      : [502, { error: 'Wallet data is unavailable right now.' }];
  }
  const l = await live();
  const value = {
    ...matchHoldings(balances, l.tokens),
    weekend: l.weekend,
    inProgress: l.inProgress,
  };
  walletCache.set(address, value);
  return [200, value];
}

// Behind Caddy the last X-Forwarded-For entry is the client address Caddy saw.
const clientIp = (req: IncomingMessage) =>
  String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .at(-1)
    ?.trim() ||
  req.socket.remoteAddress ||
  'unknown';

function json(res: ServerResponse, status: number, body: unknown, maxAge = 0) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
  });
  res.end(
    JSON.stringify(status === 200 ? { ...(body as object), attribution: ATTRIBUTION } : body),
  );
}

createServer(async (req, res) => {
  try {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
    const route = routes[path];
    if (route) return json(res, 200, await route.get(), route.ttl);
    if (path.startsWith('/api/wallet/')) {
      const [status, body] = await wallet(decodeURIComponent(path.slice(12)), clientIp(req));
      return json(res, status, body);
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: 'Internal error' });
  }
}).listen(PORT, HOST, () => console.log(`listening on http://${HOST}:${PORT}`));
