import { SLOT_LABEL, type Metrics, type Slot } from '../api';

const W = 1160;
const H = 340;
const L = 48;
const T = 40;
const B = 290;

export interface CurvePoint {
  slot: Slot;
  leadHours: number;
  m: Metrics;
}

// Correlation with the real gap against hours before the open, with 95% intervals.
// The last hour is inside US premarket, so it is drawn hollow in a shaded band.
export function TrustCurve({ points }: { points: CurvePoint[] }) {
  const maxLead = Math.max(30, ...points.map((p) => p.leadHours));
  const yMin = Math.min(0, ...points.flatMap((p) => (p.m.corrCI ? [p.m.corrCI[0]] : [])));
  const lo = Math.floor(yMin * 5) / 5; // round down to 0.2
  const x = (h: number) => L + ((maxLead - h) / maxLead) * (W - L - 60);
  const y = (c: number) => T + ((1 - c) / (1 - lo)) * (B - T);
  const ticks: number[] = [];
  for (let v = 1; v >= lo - 1e-9; v -= 0.2) ticks.push(Math.round(v * 10) / 10);
  const weekendPts = points.filter((p) => p.slot !== 'pre60' && p.m.corr !== null);
  const line = weekendPts
    .map((p, i) => `${i ? 'L' : 'M'}${x(p.leadHours)} ${y(p.m.corr!)}`)
    .join(' ');
  const pre = points.find((p) => p.slot === 'pre60');
  const desc = points
    .filter((p) => p.m.corr !== null)
    .map(
      (p) => `${SLOT_LABEL[p.slot]} (${Math.round(p.leadHours)}h before): ${p.m.corr!.toFixed(2)}`,
    )
    .join('; ');

  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Correlation with the real Monday gap. ${desc}.`}
      >
        {pre && (
          <>
            <rect
              x={x(5.5)}
              y={T - 20}
              width={W - x(5.5)}
              height={B - T + 20}
              className="premarket"
            />
            <text x={(x(5.5) + W) / 2} y={T - 6} className="axis" textAnchor="middle">
              premarket
            </text>
          </>
        )}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W} y1={y(v)} y2={y(v)} className={v === 0 ? 'zero' : 'grid'} />
            <text x={0} y={y(v) + 4} className="axis mono">
              {v.toFixed(1)}
            </text>
          </g>
        ))}
        <path d={line} className="line accent" />
        {points.map((p) =>
          p.m.corr === null ? null : (
            <g key={p.slot}>
              {p.m.corrCI && (
                <g className="ci">
                  <line
                    x1={x(p.leadHours)}
                    x2={x(p.leadHours)}
                    y1={y(p.m.corrCI[1])}
                    y2={y(p.m.corrCI[0])}
                  />
                  <line
                    x1={x(p.leadHours) - 8}
                    x2={x(p.leadHours) + 8}
                    y1={y(p.m.corrCI[1])}
                    y2={y(p.m.corrCI[1])}
                  />
                  <line
                    x1={x(p.leadHours) - 8}
                    x2={x(p.leadHours) + 8}
                    y1={y(p.m.corrCI[0])}
                    y2={y(p.m.corrCI[0])}
                  />
                </g>
              )}
              <circle
                cx={x(p.leadHours)}
                cy={y(p.m.corr)}
                r={7}
                className={p.slot === 'pre60' ? 'pt hollow' : 'pt'}
              />
              <text x={x(p.leadHours) + 14} y={y(p.m.corr) - 10} className="value mono">
                {p.m.corr.toFixed(2)}
              </text>
              <text x={x(p.leadHours)} y={H - 18} className="axis mono" textAnchor="middle">
                {SLOT_LABEL[p.slot]} · −{Math.round(p.leadHours)}h
              </text>
            </g>
          ),
        )}
      </svg>
    </figure>
  );
}
