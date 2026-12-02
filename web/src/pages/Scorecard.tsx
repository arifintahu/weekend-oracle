import { ISSUERS, pct, SLOT_LABEL, useApi, utc, type Live, type Metrics, type Slot } from '../api';
import { Card, Gap, LoadState } from '../ui';

interface Row {
  id: number;
  slot: Slot;
  token: string;
  symbol: string;
  issuer: string;
  createdAt: number;
  leadMinutes: number;
  implied: number;
  confidence: string;
  real: number | null;
  error: number | null;
  directionHit: boolean | null;
}

interface Scorecard {
  totals: { forecasts: number; scored: number; weekends: number };
  weekends: {
    monday: string;
    slots: { slot: Slot; logged: number; scored: number; metrics: Metrics | null }[];
    forecasts: Row[];
  }[];
}

// Sunday 12:00 UTC before the given Monday: the first checkpoint of that weekend.
const firstCheckpoint = (monday: string) => Date.parse(`${monday}T00:00:00Z`) / 1000 - 12 * 3600;

export function ScorecardPage() {
  const sc = useApi<Scorecard>('/api/scorecard');
  const live = useApi<Live>('/api/live');
  if (sc.state !== 'ok') return <LoadState state={sc.state} what="the scorecard" />;

  const next =
    live.state === 'ok' ? (live.data.inProgress ? live.data.weekend : live.data.next) : null;

  return (
    <div className="stack-lg">
      <section className="stack narrow" aria-labelledby="sc-title">
        <p className="eyebrow">Live scorecard · append-only</p>
        <h1 id="sc-title">Every forecast, logged before the open</h1>
        <p className="lede">
          At four checkpoints each weekend we write down every token&apos;s implied gap, with a
          timestamp. The log cannot be edited. After Monday&apos;s open each forecast is scored
          against the real gap.
        </p>
      </section>

      {sc.data.weekends.length === 0 ? (
        <Card className="pad stack">
          <h2>No forecasts yet</h2>
          <p className="muted">
            {next
              ? `The first ones lock at ${utc(firstCheckpoint(next.monday), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} UTC, before the ${utc(next.mondayOpen, { weekday: 'short', day: 'numeric', month: 'short' })} open.`
              : 'The first ones lock at the next Sunday 12:00 UTC checkpoint.'}{' '}
            Until then, the backtest shows how these reads did over the last 12 weekends.
          </p>
        </Card>
      ) : (
        sc.data.weekends.map((w, i) => <WeekendCard key={w.monday} w={w} open={i === 0} />)
      )}
    </div>
  );
}

function WeekendCard({ w, open }: { w: Scorecard['weekends'][number]; open: boolean }) {
  const scored = w.forecasts.filter((f) => f.real !== null).length;
  return (
    <Card className="pad stack">
      <div className="row-between">
        <h2>
          Weekend before Mon{' '}
          {utc(Date.parse(`${w.monday}T12:00:00Z`) / 1000, { day: 'numeric', month: 'short' })}
        </h2>
        <span className="muted small">
          {w.forecasts.length} forecasts · {scored ? `${scored} scored` : 'awaiting the open'}
        </span>
      </div>
      <ul className="slot-strip" aria-label="Checkpoints">
        {w.slots.map((s) => (
          <li key={s.slot} className="card">
            <div className="mono">{SLOT_LABEL[s.slot]} UTC</div>
            <div className="muted small">{s.logged ? `${s.logged} logged` : 'not logged'}</div>
            {s.metrics ? (
              <div className="small">
                Direction right{' '}
                <strong className="fg mono">
                  {s.metrics.hit === null ? '—' : pct(s.metrics.hit, 0)}
                </strong>
                <br />
                Avg error <strong className="fg mono">{pct(s.metrics.mae)}</strong>
              </div>
            ) : (
              <div className="small muted">{s.logged ? 'scored after the open' : ''}</div>
            )}
          </li>
        ))}
      </ul>
      <details open={open}>
        <summary>Forecast log ({w.forecasts.length})</summary>
        <div className="table-wrap">
          <table className="log">
            <thead>
              <tr>
                <th scope="col">Logged (UTC)</th>
                <th scope="col">Token</th>
                <th scope="col">Checkpoint</th>
                <th scope="col">Implied gap</th>
                <th scope="col">Confidence</th>
                <th scope="col">Real gap</th>
                <th scope="col">Error</th>
                <th scope="col">Direction (gaps over 1%)</th>
              </tr>
            </thead>
            <tbody>
              {w.forecasts.map((f) => (
                <tr key={f.id}>
                  <td className="mono">
                    {utc(f.createdAt, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <th scope="row">
                    {f.symbol} <span className="muted small">{ISSUERS[f.issuer] ?? f.issuer}</span>
                  </th>
                  <td>{SLOT_LABEL[f.slot]}</td>
                  <td>
                    <Gap value={f.implied} />
                  </td>
                  <td>{f.confidence}</td>
                  <td>{f.real === null ? '—' : <Gap value={f.real} />}</td>
                  <td className="mono">{f.error === null ? '—' : pct(Math.abs(f.error))}</td>
                  <td>
                    {f.directionHit === null ? (
                      '—'
                    ) : (
                      <span className={f.directionHit ? 'tag ok' : 'tag miss'}>
                        {f.directionHit ? 'Right' : 'Wrong'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
