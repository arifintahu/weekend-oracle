import { useMemo, useState } from 'react';
import { ISSUERS, SLOT_LABEL, useApi, usd, utc, type Live, type LiveToken } from '../api';
import { Tape } from '../charts/Tape';
import { Card, duration, Gap, LoadState, Segmented, useNow } from '../ui';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'xstocks-ecosystem', label: 'xStocks' },
  { id: 'ondo-tokenized-assets', label: 'Ondo' },
  { id: 'backpack-securities-ecosystem', label: 'Backpack' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];

const DOTS = { high: '●●●', medium: '●●○', low: '●○○' } as const;

export function LivePage() {
  const live = useApi<Live>('/api/live');
  if (live.state !== 'ok') return <LoadState state={live.state} what="the live gauge" />;
  return <LiveView live={live.data} />;
}

function LiveView({ live }: { live: Live }) {
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('all');
  const w = live.weekend;
  const spy = live.tokens.find((t) => t.symbol === live.tape?.token);
  const tokens = useMemo(
    () =>
      live.tokens
        .filter((t) => t.implied !== null && (filter === 'all' || t.issuer === filter))
        .sort((a, b) => Math.abs(b.implied!) - Math.abs(a.implied!)),
    [live.tokens, filter],
  );
  const range = `${utc(w.fridayClose, { day: 'numeric', month: 'short' })}–${utc(w.mondayOpen, { day: 'numeric', month: 'short' })}`;

  return (
    <div className="stack-lg">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">
            {live.inProgress ? `Weekend of ${range} · NYSE closed` : `Last weekend · ${range}`}
          </p>
          <h1 id="hero-title">
            {live.inProgress ? 'Where will Monday open?' : 'How did the tokens call Monday?'}
          </h1>
          <p className="lede">
            Tokenized stocks on Solana trade all weekend. Their price implies Monday&apos;s opening
            gap
            {live.inProgress
              ? `. Here is that read right now for ${tokens.length} tokens, and how much to trust it.`
              : ', read at Mon 06:00 UTC, next to the gap that actually happened.'}
          </p>
        </div>
        <Card className="countdown">
          {live.inProgress ? (
            <>
              <span className="muted">NYSE opens in</span>
              <span className="mono big">{duration(w.mondayOpen - now)}</span>
              <span className="mono muted">
                {utc(w.mondayOpen, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                UTC
              </span>
            </>
          ) : live.next ? (
            <>
              <span className="muted">Next weekend read starts in</span>
              <span className="mono big">{duration(live.next.fridayClose - now)}</span>
              <span className="mono muted">
                Friday close ·{' '}
                {utc(live.next.fridayClose, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                UTC
              </span>
            </>
          ) : (
            <span className="muted">Market open</span>
          )}
          <ul className="checkpoints" aria-label="Forecast checkpoints">
            {live.checkpoints.map((c) => (
              <li key={c.slot} className={c.logged ? 'on' : ''}>
                {SLOT_LABEL[c.slot]}
                {c.logged ? ' ✓' : ''}
                <span className="sr-only">{c.logged ? ' (logged)' : ' (not logged)'}</span>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <Card className="pad">
        <div className="row-between">
          <div>
            <h2>The weekend tape · {live.tape?.token ?? 'S&P 500'}</h2>
            <p className="muted small">
              Friday close → Monday open,{' '}
              {utc(w.fridayClose, { hour: '2-digit', minute: '2-digit' })}–
              {utc(w.mondayOpen, { hour: '2-digit', minute: '2-digit' })} UTC
            </p>
          </div>
          {spy?.implied != null && (
            <div className="readout">
              <span className="muted">
                {live.inProgress ? 'Implied gap now' : 'Implied at Mon 06:00'}
              </span>
              <Gap value={spy.implied} size="xl" />
              {spy.real != null && (
                <span className="muted small">
                  Real gap <Gap value={spy.real} />
                </span>
              )}
            </div>
          )}
        </div>
        <Tape live={live} />
      </Card>

      <section className="stack" aria-labelledby="tokens-title">
        <div className="row-between">
          <h2 id="tokens-title" className="h-lg">
            Implied Monday gap, by token
          </h2>
          <Segmented
            label="Filter by issuer"
            options={[...FILTERS]}
            value={filter}
            onChange={setFilter}
          />
        </div>
        {tokens.length === 0 ? (
          <Card className="pad muted">No token prices for this weekend yet.</Card>
        ) : (
          <ul className="token-grid">
            {tokens.map((t) => (
              <TokenCard key={t.token} t={t} />
            ))}
          </ul>
        )}
        <p className="muted small">
          Depth = Solana DEX cost to move the price 2%. Confidence combines depth and time to the
          open; it is a heuristic, not a probability. Ondo tokens have little Solana DEX liquidity.
        </p>
      </section>
    </div>
  );
}

function TokenCard({ t }: { t: LiveToken }) {
  const hit =
    t.real !== null && t.implied !== null && Math.abs(t.real) > 0.001
      ? t.implied > 0 === t.real > 0
      : null;
  return (
    <li className="card token">
      <div>
        <div className="token-head">
          <span className="token-symbol">{t.symbol}</span>
          <span className="pill">{ISSUERS[t.issuer] ?? t.issuer}</span>
        </div>
        <div className="token-name muted small" title={t.stockName}>
          {t.stockName}
        </div>
      </div>
      <Gap value={t.implied!} size="lg" />
      {t.real !== null && (
        <div className="token-real small">
          Real gap <Gap value={t.real} />
          {hit !== null && (
            <span className={hit ? 'tag ok' : 'tag miss'}>
              {hit ? 'Direction right' : 'Direction wrong'}
            </span>
          )}
        </div>
      )}
      <dl className="token-foot small">
        <div>
          <dt>Confidence</dt>
          <dd>
            <strong className="fg">{t.confidence ?? '—'}</strong>
            {t.confidence && (
              <span aria-hidden="true" className="dots">
                {DOTS[t.confidence]}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Solana depth (2%)</dt>
          <dd className="mono">{t.depthUsd ? usd(t.depthUsd) : 'none'}</dd>
        </div>
      </dl>
    </li>
  );
}
