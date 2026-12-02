import { runTick, type Env } from './cron';

// Public routes serve derived aggregates only, never raw CoinGecko responses.
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/status') {
      // D1 free tier allows 5M row reads/day: keep this cheap (no scans of prices) and cached.
      const cache = caches.default;
      const hit = await cache.match(req);
      if (hit) return hit;
      const counts = await env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM tokens) AS tokens, (SELECT COUNT(*) FROM forecasts) AS forecasts,
                (SELECT COUNT(*) FROM scores) AS scored`,
      ).first();
      const runs = await env.DB.prepare(
        `SELECT started_at, task, ok FROM runs ORDER BY id DESC LIMIT 12`,
      ).all();
      const res = Response.json(
        { counts, recent_runs: runs.results, attribution: 'Data by CoinGecko API' },
        { headers: { 'cache-control': 'public, max-age=60' } },
      );
      ctx.waitUntil(cache.put(req, res.clone()));
      return res;
    }
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runTick(env, event.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
