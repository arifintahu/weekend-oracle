import { useEffect, useState } from 'react';

interface Status {
  counts: {
    tokens: number;
    price_points: number;
    ref_bars: number;
    forecasts: number;
    scored: number;
  };
  recent_runs: { at: string; task: string; ok: number; detail: string }[];
}

const fmt = new Intl.NumberFormat('en-US');

export function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch('/api/status')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setStatus)
      .catch(() => setError(true));
  }, []);

  const lastTick = status?.recent_runs[0]?.at;

  return (
    <>
      <main>
        <header>
          <h1>Weekend Oracle</h1>
          <p className="lede">
            US stocks close Friday and reopen Monday. Their tokenized versions on Solana trade all
            weekend. Does the weekend token price predict Monday&apos;s open, and how early can you
            trust it?
          </p>
        </header>

        <section aria-labelledby="collector">
          <h2 id="collector">Collector</h2>
          {error && <p role="alert">Status is unavailable right now.</p>}
          {!status && !error && <p aria-live="polite">Loading…</p>}
          {status && (
            <>
              <dl className="stats">
                <div>
                  <dt>Solana tokens tracked</dt>
                  <dd>{fmt.format(status.counts.tokens)}</dd>
                </div>
                <div>
                  <dt>Price points</dt>
                  <dd>{fmt.format(status.counts.price_points)}</dd>
                </div>
                <div>
                  <dt>Forecasts logged</dt>
                  <dd>{fmt.format(status.counts.forecasts)}</dd>
                </div>
                <div>
                  <dt>Forecasts scored</dt>
                  <dd>{fmt.format(status.counts.scored)}</dd>
                </div>
              </dl>
              <p className="muted">
                Last run: {lastTick ? `${lastTick} UTC` : 'none yet'}. First live forecasts: Sun 6
                Dec 12:00 UTC, before the Mon 7 Dec open.
              </p>
            </>
          )}
        </section>
      </main>

      <footer>
        <p>
          Data by{' '}
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            CoinGecko API
          </a>
          . Reference prices: Alpha Vantage.
        </p>
        <p>Not financial advice. Small sample: about 12 weekends of history.</p>
      </footer>
    </>
  );
}
