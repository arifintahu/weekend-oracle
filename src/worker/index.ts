import { runTick, type Env } from './cron';

// Public routes serve derived aggregates only, never raw CoinGecko responses.
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/status') {
      const counts = await env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM tokens) AS tokens, (SELECT COUNT(*) FROM prices) AS price_points,
                (SELECT COUNT(*) FROM forecasts) AS forecasts, (SELECT COUNT(*) FROM scores) AS scored`,
      ).first();
      const runs = await env.DB.prepare(
        `SELECT task, ok, MAX(started_at) AS last_run FROM runs GROUP BY task`,
      ).all();
      return Response.json({ counts, runs: runs.results, attribution: 'Data by CoinGecko API' });
    }
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runTick(env, event.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
