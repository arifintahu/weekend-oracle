import { addDays, type Weekend } from './calendar';

export type Slot = 'sun12' | 'mon00' | 'mon06' | 'pre60';
export const SLOTS: readonly Slot[] = ['sun12', 'mon00', 'mon06', 'pre60'];

// pre60 falls inside US premarket (04:00 ET onwards): report it apart from weekend-only slots.
export const PREMARKET_SLOTS: ReadonlySet<Slot> = new Set(['pre60']);

const utc = (ymd: string, hh: number) =>
  Date.parse(`${ymd}T${String(hh).padStart(2, '0')}:00:00Z`) / 1000;

export function slotTimes(w: Weekend): Record<Slot, number> {
  return {
    sun12: utc(addDays(w.monday, -1), 12),
    mon00: utc(w.monday, 0),
    mon06: utc(w.monday, 6),
    pre60: w.mondayOpen - 3600,
  };
}

// Slots to log now. The grace window covers a late or skipped cron tick; a slot never logs
// at or after the open.
export function dueSlots(
  w: Weekend,
  nowSec: number,
  logged: ReadonlySet<Slot>,
  graceSec = 2 * 3600,
): Slot[] {
  if (nowSec >= w.mondayOpen) return [];
  const times = slotTimes(w);
  return SLOTS.filter((s) => !logged.has(s) && nowSec >= times[s] && nowSec < times[s] + graceSec);
}

export type Confidence = 'high' | 'medium' | 'low';

// Heuristic label, not a calibrated probability. Depth is the Solana DEX cost to move the
// price 2% (mean of up and down). Thresholds are documented in the README.
export function confidence(x: {
  depthUsd: number | null;
  leadMinutes: number;
  priceAgeSec: number;
}): Confidence {
  // too little liquidity to trust the price at all, however close the open is
  if (x.depthUsd === null || x.depthUsd < 10_000 || x.priceAgeSec > 2 * 3600) return 'low';
  const depthPts = x.depthUsd >= 50_000 ? 2 : x.depthUsd >= 10_000 ? 1 : 0;
  const leadPts = x.leadMinutes <= 9 * 60 ? 2 : x.leadMinutes <= 15 * 60 ? 1 : 0;
  const pts = depthPts + leadPts;
  return pts >= 3 ? 'high' : pts === 2 ? 'medium' : 'low';
}
