// Gap math. Gaps are fractions (0.02 = +2%).

function ratio(a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) throw new Error(`prices must be positive: ${a}, ${b}`);
  return a / b - 1;
}

// Token price now against the token price at Friday's close.
export const impliedGap = (tokenNow: number, tokenAtFridayClose: number) =>
  ratio(tokenNow, tokenAtFridayClose);

// The stock's Monday open against its Friday close (reference data).
export const realGap = (mondayOpen: number, fridayClose: number) => ratio(mondayOpen, fridayClose);

// Last price at or before `ts` from a series sorted by time, or null if older than maxStaleSec.
export function priceAt(
  series: readonly (readonly [number, number])[],
  ts: number,
  maxStaleSec = 2 * 3600,
): number | null {
  let lo = 0;
  let hi = series.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid]![0] <= ts) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0) return null;
  const [at, price] = series[found]!;
  return ts - at <= maxStaleSec ? price : null;
}
