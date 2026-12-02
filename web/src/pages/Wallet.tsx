import { useState, type FormEvent } from 'react';
import { ISSUERS, usd, utc, type Confidence, type Weekend } from '../api';
import { Card, Gap, Stat } from '../ui';
import { connectAddress, useSolanaWallets } from '../wallets';

interface Holding {
  token: string;
  symbol: string;
  stockName: string;
  issuer: string;
  amount: number;
  valueUsd: number;
  implied: number | null;
  real: number | null;
  expectedUsd: number | null;
  confidence: Confidence | null;
}

interface WalletResult {
  holdings: Holding[];
  totalValueUsd: number;
  coveredValueUsd: number;
  expectedUsd: number;
  weekend: Weekend;
  inProgress: boolean;
}

type State =
  | { s: 'idle' }
  | { s: 'loading' }
  | { s: 'error'; msg: string }
  | { s: 'ok'; address: string; data: WalletResult };

const signedUsd = (x: number) => `${x >= 0 ? '+' : '−'}${usd(Math.abs(x))}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// Public Solana wallets that held tracked tokenized stocks on 2 Dec 2026 (from CoinGecko's
// top-holder data), so anyone can try the view without a wallet of their own.
const SAMPLES = [
  { label: 'Large xStocks holder', address: 'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS' },
  { label: 'Backpack + xStocks mix', address: 'EPzqisGz8Q9s1tLrgTXp8QZfdQSGwxLLFS998mr8d4v5' },
  { label: 'Small Ondo holder', address: 'EP8wkp2QEqGT6rZL9JyCXqdV3VcLWyqfR7PgeNdsSMmv' },
];

export function WalletPage() {
  const wallets = useSolanaWallets();
  const [input, setInput] = useState('');
  const [state, setState] = useState<State>({ s: 'idle' });

  async function look(address: string) {
    setState({ s: 'loading' });
    try {
      const r = await fetch(`/api/wallet/${encodeURIComponent(address)}`);
      const body = await r.json();
      if (!r.ok) return setState({ s: 'error', msg: body.error ?? 'Lookup failed.' });
      setState({ s: 'ok', address, data: body as WalletResult });
    } catch {
      setState({ s: 'error', msg: 'Could not reach the server. Try again.' });
    }
  }

  async function connect(i: number) {
    try {
      const address = await connectAddress(wallets[i]!);
      if (!address) return setState({ s: 'error', msg: 'The wallet shared no account.' });
      setInput(address);
      await look(address);
    } catch {
      setState({ s: 'error', msg: 'Connection was cancelled.' });
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const a = input.trim();
    if (a) look(a);
  }

  return (
    <div className="stack-lg">
      <section className="stack narrow" aria-labelledby="w-title">
        <p className="eyebrow">My wallet · read-only</p>
        <h1 id="w-title">What does the weekend say about your holdings?</h1>
        <p className="lede">
          Connect a Solana wallet or paste an address. We match the tokenized stocks it holds and
          show the Monday gap their weekend price implies.
        </p>
      </section>

      <Card className="pad stack">
        {wallets.length > 0 && (
          <div className="wallet-buttons" role="group" aria-label="Connect a wallet">
            {wallets.map((w, i) => (
              <button key={w.name} type="button" className="btn" onClick={() => connect(i)}>
                <img src={w.icon} alt="" width={20} height={20} />
                Connect {w.name}
              </button>
            ))}
          </div>
        )}
        <form className="address-form" onSubmit={submit}>
          <label htmlFor="address">Solana wallet address</label>
          <div className="address-row">
            <input
              id="address"
              name="address"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. 7xKX…AsU"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="address-help"
            />
            <button type="submit" className="btn primary" disabled={state.s === 'loading'}>
              {state.s === 'loading' ? 'Checking…' : 'Check holdings'}
            </button>
          </div>
          <p id="address-help" className="muted small">
            Only the public address is used. Nothing is signed or stored. The 100 largest holdings
            by value are checked.
          </p>
        </form>
        <div className="samples" role="group" aria-labelledby="samples-label">
          <span id="samples-label" className="muted small">
            No wallet? Try a sample:
          </span>
          {SAMPLES.map((s) => (
            <button
              key={s.address}
              type="button"
              className="btn sample"
              disabled={state.s === 'loading'}
              onClick={() => {
                setInput(s.address);
                look(s.address);
              }}
            >
              {s.label} <span className="mono muted">{short(s.address)}</span>
            </button>
          ))}
        </div>
        {state.s === 'error' && (
          <p role="alert" className="error">
            {state.msg}
          </p>
        )}
      </Card>

      {state.s === 'ok' && <Result address={state.address} data={state.data} />}
    </div>
  );
}

function Result({ address, data }: { address: string; data: WalletResult }) {
  const pctMove = data.coveredValueUsd ? data.expectedUsd / data.coveredValueUsd : null;
  const when = data.inProgress
    ? 'implied now for the next open'
    : `as read at Mon 06:00 UTC, ${utc(data.weekend.mondayOpen, { day: 'numeric', month: 'short' })}`;

  if (data.holdings.length === 0) {
    return (
      <Card className="pad" aria-live="polite">
        <h2>No tracked tokenized stocks in {short(address)}</h2>
        <p className="muted">
          We track xStocks, Ondo and Backpack tokens for 22 US stocks and ETFs on Solana.
        </p>
      </Card>
    );
  }
  return (
    <section className="stack" aria-labelledby="r-title" aria-live="polite">
      <h2 id="r-title" className="h-lg">
        {short(address)} · {data.holdings.length} tokenized stock
        {data.holdings.length === 1 ? '' : 's'}
      </h2>
      <div className="stat-grid">
        <Stat label="Tokenized stocks held" value={usd(data.totalValueUsd)} />
        <Stat
          label="Expected move at the open"
          value={
            <span className={data.expectedUsd >= 0 ? 'up' : 'down'}>
              {signedUsd(data.expectedUsd)}
            </span>
          }
          note={
            pctMove === null
              ? 'no implied gaps yet'
              : `${(pctMove * 100).toFixed(2)}% of the value with a read, ${when}`
          }
        />
      </div>
      <div className="table-wrap card">
        <table>
          <thead>
            <tr>
              <th scope="col">Token</th>
              <th scope="col">Value</th>
              <th scope="col">Implied gap</th>
              <th scope="col">Expected move</th>
              {!data.inProgress && <th scope="col">Real gap</th>}
              <th scope="col">Confidence</th>
            </tr>
          </thead>
          <tbody>
            {data.holdings.map((h) => (
              <tr key={h.token}>
                <th scope="row">
                  <span className="token-symbol">{h.symbol}</span>{' '}
                  <span className="muted small">
                    {h.stockName} · {ISSUERS[h.issuer] ?? h.issuer}
                  </span>
                </th>
                <td className="mono">{usd(h.valueUsd)}</td>
                <td>{h.implied === null ? '—' : <Gap value={h.implied} />}</td>
                <td
                  className={`mono ${h.expectedUsd === null ? '' : h.expectedUsd >= 0 ? 'up' : 'down'}`}
                >
                  {h.expectedUsd === null ? '—' : signedUsd(h.expectedUsd)}
                </td>
                {!data.inProgress && <td>{h.real === null ? '—' : <Gap value={h.real} />}</td>}
                <td>{h.confidence ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Expected move = value × implied gap. It is what the weekend price says, not a prediction we
        stand behind: see the backtest for how often it was right. Not financial advice.
      </p>
    </section>
  );
}
