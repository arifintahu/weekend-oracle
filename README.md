# Weekend Oracle

US stocks close Friday 16:00 ET and reopen Monday. Their tokenized versions on Solana (xStocks,
Ondo, Backpack) trade all weekend. Weekend Oracle measures whether the weekend token price predicts
Monday's opening gap, how early the signal can be trusted, and for which tokens. It also logs
timestamped forecasts before each open and scores them afterwards.

> Not financial advice. The sample is small (about 12 weekends of history, plus the live weekends
> logged since 5 Dec 2026), so every number is shown with its sample size.

**All work in this repository is new, built for the Long Tail hackathon from 1 Dec 2026.**

Live: https://weekend-oracle.arifintahu.com (API: `/api/status`)

Pages: **Live** (implied Monday gap per token, weekend tape, countdown), **Backtest** (how early
the signal can be trusted, with 95% intervals and a market-factor control), **Scorecard** (every
logged forecast and its score), **My wallet** (read-only: the expected Monday move for the
tokenized stocks a Solana wallet holds).

## Screenshots

**Live**: the implied Monday gap per token, the weekend tape for SPY with the four forecast
checkpoints, and (on weekdays) last weekend's reads next to the gaps that happened.

![Live page: weekend tape and implied Monday gap by token](docs/screenshots/live.png)

**Backtest**: how early the weekend price can be trusted, with 95% intervals, a minus-market (SPY)
control and results by issuer.

![Backtest page: trust curve with 95% intervals and results by issuer](docs/screenshots/backtest.png)

**My wallet**: a read-only view of the tokenized stocks a Solana wallet holds and the move their
weekend price implies. Three sample wallets let anyone try it without a wallet of their own.

![Wallet page: holdings with implied gap and expected move](docs/screenshots/wallet.png)

## How it works

1. **Collector** (a Node tick run every 30 min by a systemd timer, data in SQLite): token prices
   for 61 Solana tokens across 22 US stocks and ETFs, Solana liquidity every hour, and official
   daily open/close bars from the reference source on weekdays at 22:30 UTC.
2. **Forecast logger**: at Sun 12:00 UTC, Mon 00:00 UTC, Mon 06:00 UTC and 60 minutes before the
   open, it writes one forecast per token: `implied gap = token price now / token price at Friday
close - 1`, plus a confidence label. The `forecasts` table is append-only, enforced by database
   triggers.
3. **Scorer**: after the open, each forecast is scored against the real gap
   (`Monday open / Friday close - 1`).
4. **Backtest**: the same reads replayed over 90 days of hourly prices. Correlation, direction hit
   rate (gaps over 1%) and average error per checkpoint, issuer and token. 95% intervals resample
   whole weekends, because tokens on one weekend move together. "Minus market" subtracts SPY's
   gap from both sides, so only stock-specific moves count.

Calendar: open and close times come from an NYSE holiday and early-close table with US DST rules
(`src/core/calendar.ts`). A weekend is scored only when the reference data has consecutive Friday
and Monday bars and both are full trading days in the table. Early closes (such as 27 Nov 2026,
13:00 ET) use the early close time.

The 60-minutes-before-open forecast falls inside US premarket trading, so it is reported apart from
the weekend-only forecasts.

### Confidence label

A heuristic, not a calibrated probability:

- **Depth**: Solana DEX cost to move the price 2%, the mean of up and down, summed over markets.
  ≥ $50k scores 2 points, ≥ $10k scores 1.
- **Lead time**: ≤ 9 h before the open scores 2 points, ≤ 15 h scores 1.
- 3–4 points is `high`, 2 is `medium`, otherwise `low`. A price older than 2 h, or Solana depth
  under $10k (or none), is always `low`.

## How the CoinGecko API is used

| Endpoint                                               | Drives                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `GET /rwas/{id}?tokens=true`                           | Universe: tokens per stock, issuer, Solana mint (`platforms.solana`)         |
| `GET /simple/price`                                    | Live token price every 30 min (one batched call)                             |
| `GET /coins/{id}/market_chart?interval=hourly&days=90` | 90-day hourly backfill, weekends included                                    |
| `GET /onchain/networks/solana/tokens/multi/{mints}`    | Solana pool reserve and 24h volume per mint                                  |
| `GET /rwas/{id}/tickers?depth=true`                    | 2% depth (`cost_to_move_up_usd` / `cost_to_move_down_usd`) of Solana markets |
| `GET /onchain/wallets/{address}/balances`              | Wallet view: a wallet's top 100 holdings, matched to tracked mints           |

The key is used only server-side (tick, backfill, wallet lookups), sent as the `x-cg-pro-api-key` header.
Public routes serve only derived numbers (gaps, scores, labels), never raw CoinGecko responses.
Data by CoinGecko API ([attribution guide](https://brand.coingecko.com/resources/attribution-guide)).

## How Solana is used

- Every tracked asset is a Solana SPL token (xStocks, Ondo and Backpack mints). Liquidity and depth
  come from Solana onchain pools and DEX markets.
- Read-only wallet view: connect a Solana wallet (Wallet Standard: Phantom, Solflare, Backpack) or
  paste an address, or pick one of three public sample wallets. The server matches its holdings to the tracked Solana mints and shows each
  one's implied Monday gap and expected dollar move. Only the public address is used; nothing is
  signed or stored. Lookups are cached for 5 minutes and rate limited (6 per minute per visitor,
  300 per hour overall).

## Reference prices

The official Friday close and Monday open come from [Alpha Vantage](https://www.alphavantage.co)
`TIME_SERIES_DAILY` (free tier, 25 requests/day), fetched for all 22 symbols once each weekday
at 22:30 UTC. The source can be swapped through the `ReferenceSource` interface in
`src/core/reference.ts`. Only derived gaps are shown publicly.

## Setup

Requirements: Node 22.13+ (uses the built-in `node:sqlite`), pnpm, a CoinGecko API key, and an
Alpha Vantage key. No database server or cloud account is needed.

```sh
pnpm install
cp .env.example .env          # fill in CG_API_KEY and AV_API_KEY
pnpm backfill                 # 90 days of hourly token prices into data/weekend-oracle.db
pnpm backfill --refs          # same, plus reference bars (22 Alpha Vantage calls)
pnpm tick                     # one collect / forecast / score run
pnpm start                    # API on http://127.0.0.1:8797
pnpm dev:web                  # UI on http://localhost:5173 (React + Vite, proxies /api)
curl localhost:8797/api/status
```

Deploy (any Linux host with Node 22.13+, systemd and Caddy that imports
`/etc/caddy/conf.d/*.caddy`). Set `VPS_HOST` (and optionally `WEB_DOMAIN`) in `.env`, then:

```sh
pnpm run deploy --backfill    # first deploy: code, units, Caddy site, then 90 days of prices
pnpm run deploy               # every redeploy after that (safe to repeat)
```

`deploy/deploy.sh` bundles `dist/`, copies it to `~/weekend-oracle`, writes the env file
(mode 600), installs the 30-minute tick timer and the API service, copies the UI to `/var/www/weekend-oracle`,
writes the Caddy site (UI at `/`, API at `/api/*`), and ends with
an HTTPS health check. It needs bash, ssh and scp (Git Bash on Windows). Logs on the host:
`journalctl -u weekend-oracle-tick -u weekend-oracle-web`.

Checks: `pnpm lint` (ESLint and tsc), `pnpm test` (Vitest: calendar, gap, forecast slots, confidence,
scoring, reference parsing, and the forecast-and-score flow on an in-memory SQLite database),
`pnpm build` (esbuild bundles).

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
