# Weekend Oracle

US stocks close Friday 16:00 ET and reopen Monday. Their tokenized versions on Solana (xStocks,
Ondo, Backpack) trade all weekend. Weekend Oracle measures whether the weekend token price predicts
Monday's opening gap, how early the signal can be trusted, and for which tokens. It also logs
timestamped forecasts before each open and scores them afterwards.

> Not financial advice. The sample is small (about 12 weekends of history, plus the live weekends
> logged since 5 Dec 2026), so every number is shown with its sample size.

**All work in this repository is new, built for the Long Tail hackathon from 1 Dec 2026.**

Status: collector, forecast logger and scorer are done. The web UI (gauge, backtest, scorecard,
wallet view) is in progress.

## How it works

1. **Collector** (Cloudflare Worker cron, every 30 min): token prices for 61 Solana tokens across
   22 US stocks and ETFs, Solana liquidity every hour, and official daily open/close bars from the
   reference source.
2. **Forecast logger**: at Sun 12:00 UTC, Mon 00:00 UTC, Mon 06:00 UTC and 60 minutes before the
   open, it writes one forecast per token: `implied gap = token price now / token price at Friday
   close - 1`, plus a confidence label. The `forecasts` table is append-only, enforced by database
   triggers.
3. **Scorer**: after the open, each forecast is scored against the real gap
   (`Monday open / Friday close - 1`).

Calendar: open and close times come from an NYSE holiday and early-close table with US DST rules
(`src/worker/calendar.ts`). A weekend is scored only when the reference data has consecutive Friday
and Monday bars and both are full trading days in the table. Early closes (such as 27 Nov 2026,
13:00 ET) use the early close time.

The 60-minutes-before-open forecast falls inside US premarket trading, so it is reported apart from
the weekend-only forecasts.

### Confidence label

A heuristic, not a calibrated probability:

- **Depth**: Solana DEX cost to move the price 2%, the mean of up and down, summed over markets.
  ≥ $50k scores 2 points, ≥ $10k scores 1.
- **Lead time**: ≤ 9 h before the open scores 2 points, ≤ 15 h scores 1.
- 3–4 points is `high`, 2 is `medium`, otherwise `low`. A price older than 2 h, or no measurable
  Solana depth, is always `low`.

## How the CoinGecko API is used

| Endpoint | Drives |
|---|---|
| `GET /rwas/{id}?tokens=true` | Universe: tokens per stock, issuer, Solana mint (`platforms.solana`) |
| `GET /simple/price` | Live token price every 30 min (one batched call) |
| `GET /coins/{id}/market_chart?interval=hourly&days=90` | 90-day hourly backfill, weekends included |
| `GET /onchain/networks/solana/tokens/multi/{mints}` | Solana pool reserve and 24h volume per mint |
| `GET /rwas/{id}/tickers?depth=true` | 2% depth (`cost_to_move_up_usd` / `cost_to_move_down_usd`) of Solana markets |

The key is used only by the Worker and the backfill script, sent as the `x-cg-pro-api-key` header.
Public routes serve only derived numbers (gaps, scores, labels), never raw CoinGecko responses.
Data by CoinGecko API ([attribution guide](https://brand.coingecko.com/resources/attribution-guide)).

## How Solana is used

- Every tracked asset is a Solana SPL token (xStocks, Ondo and Backpack mints). Liquidity and depth
  come from Solana onchain pools and DEX markets.
- Planned: a read-only wallet view. Connect a Solana wallet and see the expected Monday gap for the
  tokenized stocks it holds.

## Reference prices

The official Friday close and Monday open come from [Alpha Vantage](https://www.alphavantage.co)
`TIME_SERIES_DAILY` (free tier, 25 requests/day). Alpha Vantage throttles requests from
Cloudflare's shared IPs, so this job runs on a small VPS instead: `scripts/refs.ts` is bundled to
one file and run by a systemd timer at 22:30 UTC on weekdays. It fetches all 22 symbols and upserts
the bars into D1 through the Cloudflare REST API. The source can be swapped through the
`ReferenceSource` interface in `src/worker/reference.ts`. Only derived gaps are shown publicly.

## Setup

Requirements: Node 22+, pnpm, a Cloudflare account (free plan works), a CoinGecko API key, and an
Alpha Vantage key.

```sh
pnpm install
cp .env.example .env              # fill in the keys (used by the backfill script)
cp .dev.vars.example .dev.vars    # same keys, for wrangler dev
pnpm db:migrate:local
pnpm backfill                     # 90 days of hourly prices (+ reference bars) into local D1
pnpm dev                          # then: curl "localhost:8787/cdn-cgi/handler/scheduled"
curl localhost:8787/api/status
```

Deploy:

```sh
pnpm exec wrangler d1 create weekend-oracle   # put the id in wrangler.jsonc
pnpm db:migrate:remote
pnpm exec wrangler secret put CG_API_KEY
pnpm run deploy
pnpm backfill --remote
pnpm deploy:refs          # VPS job; needs VPS_HOST, AV_API_KEY, VPS_D1_TOKEN in .env
```

Checks: `pnpm lint` (ESLint and tsc), `pnpm test` (Vitest: calendar, gap, forecast slots, confidence,
scoring, reference parsing), `pnpm build` (wrangler dry-run bundle).

## Pilot caveats

A pilot before the build (10 tickers, 12 weekends, 90 days) found a correlation of 0.65 at
Sun 12:00 UTC, 0.73 at Mon 00:00 UTC and 0.77 at Mon 06:00 UTC between the token-implied gap and the
real gap. The 30-minutes-before-open figure (0.98) is inflated by US premarket trading and is not a
weekend result. The 120 samples are correlated (about 12 independent weekends), and part of the
signal is the market factor. The backtest page will report error bars and an SPY-controlled result.

## Known gaps

- `tickers?depth=true` returns the first page of markets (100), so depth for heavily listed stocks
  may be undercounted.
- Ondo tokens show little or no Solana DEX liquidity, so they are labelled `low`.
- The NYSE calendar table covers 2026–2027.
- On the Workers Free plan, D1 allows 100k row writes and 5M row reads per day. The 90-day
  backfill writes about 112k rows, so it uses up a day's write quota on its own: run it on a fresh
  day, or on the Paid plan. Normal collection writes about 5k rows a day.
