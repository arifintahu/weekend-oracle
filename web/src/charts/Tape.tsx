import { SLOT_LABEL, signedPct, utc, type Live } from '../api';

const W = 1160;
const H = 260;
const L = 56; // left gutter for y labels
const T = 20;
const B = 220; // plot bottom

// The weekend tape: token-implied gap from Friday close to Monday open, with the four
// forecast checkpoints and the US premarket window marked.
export function Tape({ live }: { live: Live }) {
  const tape = live.tape;
  if (!tape || tape.points.length < 2) {
    return <p className="muted">Not enough weekend price points yet to draw the tape.</p>;
  }
  const { fridayClose: t0, mondayOpen: t1 } = live.weekend;
  const maxAbs = Math.max(0.01, ...tape.points.map(([, g]) => Math.abs(g)));
  const lim = Math.ceil(maxAbs * 200) / 200; // round up to 0.5%
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - 10);
  const y = (g: number) => T + ((lim - g) / (2 * lim)) * (B - T);
  const path = tape.points
    .map(([t, g], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(g).toFixed(1)}`)
    .join(' ');
  const last = tape.points.at(-1)!;
  const premarket = t1 - 5.5 * 3600; // 04:00 ET

  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Weekend tape for ${tape.token}: implied gap ${signedPct(last[1])} at ${utc(last[0], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} UTC`}
      >
        <rect
          x={x(premarket)}
          y={T}
          width={x(t1) - x(premarket)}
          height={B - T}
          className="premarket"
        />
        <text x={(x(premarket) + x(t1)) / 2} y={T + 14} className="axis" textAnchor="middle">
          US premarket
        </text>
        {[lim, 0, -lim].map((g) => (
          <g key={g}>
            <line x1={L} x2={W} y1={y(g)} y2={y(g)} className={g === 0 ? 'zero' : 'grid'} />
            <text x={0} y={y(g) + 4} className="axis mono">
              {g === 0 ? '0.0%' : signedPct(g).replace('.00', '.0')}
            </text>
          </g>
        ))}
        <path d={path} className="line" />
        <circle cx={x(last[0])} cy={y(last[1])} r={5} className="dot" />
        {live.checkpoints.map((c) => (
          <g key={c.slot}>
            <path
              d={`M${x(c.at)} ${B + 4} l7 7 l-7 7 l-7 -7z`}
              className={c.logged ? 'cp cp-on' : 'cp'}
            />
            <text x={x(c.at)} y={B + 34} className="axis mono" textAnchor="middle">
              {SLOT_LABEL[c.slot]}
            </text>
          </g>
        ))}
        <text x={L} y={B + 34} className="axis mono">
          Fri close
        </text>
      </svg>
      <figcaption>
        {tape.token} price vs its Friday close. Diamonds mark the forecast checkpoints (filled =
        logged). The shaded window is US premarket, reported apart from weekend-only reads.
      </figcaption>
    </figure>
  );
}
