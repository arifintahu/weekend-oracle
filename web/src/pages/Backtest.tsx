import { useState } from 'react';
import { ISSUERS, pct, SLOT_LABEL, useApi, type Backtest, type Metrics } from '../api';
import { TrustCurve } from '../charts/TrustCurve';
import { Card, LoadState, Segmented, Stat } from '../ui';

type Mode = 'raw' | 'minusMarket';
const MODES = [
  { id: 'raw' as const, label: 'Raw gap' },
  { id: 'minusMarket' as const, label: 'Minus market (SPY)' },
];

const ci = (c: [number, number] | null | undefined, f: (x: number) => string) =>
  c ? `${f(c[0])} – ${f(c[1])}` : '—';
const corr = (x: number) => x.toFixed(2);

export function BacktestPage() {
  const bt = useApi<Backtest>('/api/backtest');
  if (bt.state !== 'ok') return <LoadState state={bt.state} what="the backtest" />;
  return <BacktestView bt={bt.data} />;
}

function BacktestView({ bt }: { bt: Backtest }) {
  const [mode, setMode] = useState<Mode>('raw');
  const slots = bt.summary.slots;
  if (slots.length === 0) {
    return (
      <Card className="pad">
        <h1>Backtest</h1>
        <p className="muted">
          No scored weekends yet: reference prices arrive after the next US close.
        </p>
      </Card>
    );
  }
  const key = slots.find((s) => s.slot === 'mon06') ?? slots.at(-1)!;
  const k = key[mode];
  const issuers = bt.summary.issuers.filter((i) => i.slot === key.slot);

  return (
    <div className="stack-lg">
      <section className="stack narrow" aria-labelledby="bt-title">
        <p className="eyebrow">
          Backtest · {bt.weekends.first} to {bt.weekends.last} · {bt.weekends.count} weekends
        </p>
        <h1 id="bt-title">How early can you trust the weekend price?</h1>
        <p className="lede">
          The closer to Monday&apos;s open, the better the token price tracks the real opening gap.
          The signal is there by Sunday noon and sharpens overnight.
        </p>
      </section>

      <section aria-label={`Key results at ${SLOT_LABEL[key.slot]} UTC`} className="stat-grid">
        <Stat
          label={`Correlation at ${SLOT_LABEL[key.slot]} UTC`}
          value={k.corr === null ? '—' : corr(k.corr)}
          note={`95% interval ${ci(k.corrCI, corr)}`}
        />
        <Stat
          label="Direction right, gaps over 1%"
          value={k.hit === null ? '—' : pct(k.hit, 0)}
          note={`${k.hitN} gaps · interval ${ci(k.hitCI, (x) => pct(x, 0))}`}
        />
        <Stat
          label="Average error of the token read"
          value={pct(k.mae)}
          note={`vs ${pct(k.maeZero)} if you guess no gap`}
        />
        <Stat
          label="Weekends in the sample"
          value={bt.weekends.count}
          note={`${k.n} token-weekends; they move together, so intervals resample whole weekends`}
        />
      </section>

      <Card className="pad stack">
        <div className="row-between">
          <div>
            <h2>The trust curve</h2>
            <p className="muted small">
              Correlation with the real gap, by hours before the open. Bars: 95% interval.
            </p>
          </div>
          <Segmented label="Market factor" options={MODES} value={mode} onChange={setMode} />
        </div>
        <TrustCurve
          points={slots.map((s) => ({ slot: s.slot, leadHours: s.leadHours, m: s[mode] }))}
        />
        <p className="muted small">
          {mode === 'raw'
            ? 'Raw: token-implied gap vs real gap. Part of this is the whole market moving together.'
            : 'Minus market: SPY’s gap is taken out of both sides, so only stock-specific moves count.'}{' '}
          The last read, an hour before the open, is inside US premarket trading and is not a
          weekend result.
        </p>
        <details>
          <summary>Show as a table</summary>
          <div className="table-wrap">
            <SlotTable rows={slots.map((s) => ({ label: SLOT_LABEL[s.slot], m: s[mode] }))} />
          </div>
        </details>
      </Card>

      <Card className="pad stack">
        <h2>By issuer, at {SLOT_LABEL[key.slot]} UTC</h2>
        <div className="table-wrap">
          <SlotTable
            first="Issuer"
            rows={issuers.map((i) => ({ label: ISSUERS[i.issuer] ?? i.issuer, m: i.raw }))}
          />
        </div>
        <p className="muted small">
          Ondo tokens track the gap well despite little Solana DEX liquidity: their CoinGecko price
          also draws on Ondo&apos;s own market. Confidence labels count only Solana depth, so they
          rate Ondo low.
        </p>
      </Card>
    </div>
  );
}

function SlotTable({
  rows,
  first = 'Signal read at',
}: {
  rows: { label: string; m: Metrics }[];
  first?: string;
}) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">{first}</th>
          <th scope="col">Correlation (95% interval)</th>
          <th scope="col">Direction right, gaps &gt; 1%</th>
          <th scope="col">Avg error</th>
          <th scope="col">Avg error, no-gap guess</th>
          <th scope="col">Samples</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, m }) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td className="mono">
              {m.corr === null ? '—' : corr(m.corr)}{' '}
              <span className="muted">({ci(m.corrCI, corr)})</span>
            </td>
            <td className="mono">{m.hit === null ? '—' : pct(m.hit, 0)}</td>
            <td className="mono">{pct(m.mae)}</td>
            <td className="mono">{pct(m.maeZero)}</td>
            <td className="mono">{m.n}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
