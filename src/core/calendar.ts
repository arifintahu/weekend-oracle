// NYSE session calendar: open/close in UTC seconds, holidays, early closes, DST.
// Dates are 'YYYY-MM-DD' strings in New York local date.

export type Ymd = string;

// Source: NYSE holiday and early-close schedule (nyse.com/markets/hours-calendars).
const HOLIDAYS = new Set([
  '2026-01-01',
  '2026-01-19',
  '2026-02-16',
  '2026-04-03',
  '2026-05-25',
  '2026-06-19',
  '2026-07-03',
  '2026-09-07',
  '2026-11-26',
  '2026-12-25',
  '2027-01-01',
  '2027-01-18',
  '2027-02-15',
  '2027-03-26',
  '2027-05-31',
  '2027-06-18',
  '2027-07-05',
  '2027-09-06',
  '2027-11-25',
  '2027-12-24',
]);
const EARLY_CLOSE = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);
const YEARS = new Set([2026, 2027]);

function parts(ymd: Ymd): [number, number, number] {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) throw new Error(`bad date ${ymd}`);
  return [y, m, d];
}

export function addDays(ymd: Ymd, n: number): Ymd {
  const [y, m, d] = parts(ymd);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function weekday(ymd: Ymd): number {
  const [y, m, d] = parts(ymd);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

// Day of month of the n-th Sunday of a month (n is 1-based).
function nthSunday(y: number, month: number, n: number): number {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + 7 * (n - 1);
}

// US DST: second Sunday of March 02:00 local to first Sunday of November 02:00 local.
// Only session times (09:30, 13:00, 16:00) are converted, so the 02:00 edge does not matter.
function isEdt(ymd: Ymd): boolean {
  const [y, m, d] = parts(ymd);
  const start = nthSunday(y, 3, 2);
  const end = nthSunday(y, 11, 1);
  if (m > 3 && m < 11) return true;
  if (m === 3) return d >= start;
  if (m === 11) return d < end;
  return false;
}

export function etToUtc(ymd: Ymd, hh: number, mm: number): number {
  const [y, m, d] = parts(ymd);
  const offsetHours = isEdt(ymd) ? 4 : 5;
  return Date.UTC(y, m - 1, d, hh + offsetHours, mm) / 1000;
}

export function isTradingDay(ymd: Ymd): boolean {
  if (!YEARS.has(parts(ymd)[0])) throw new Error(`no NYSE calendar for ${ymd}`);
  const wd = weekday(ymd);
  return wd !== 0 && wd !== 6 && !HOLIDAYS.has(ymd);
}

export function sessionOpen(ymd: Ymd): number | null {
  return isTradingDay(ymd) ? etToUtc(ymd, 9, 30) : null;
}

export function sessionClose(ymd: Ymd): number | null {
  if (!isTradingDay(ymd)) return null;
  return EARLY_CLOSE.has(ymd) ? etToUtc(ymd, 13, 0) : etToUtc(ymd, 16, 0);
}

export interface Weekend {
  friday: Ymd;
  monday: Ymd;
  fridayClose: number; // UTC seconds
  mondayOpen: number; // UTC seconds
}

// A weekend counts only when both Friday and the following Monday are full trading days.
export function weekendForMonday(monday: Ymd): Weekend | null {
  if (weekday(monday) !== 1) return null;
  const friday = addDays(monday, -3);
  const fridayClose = sessionClose(friday);
  const mondayOpen = sessionOpen(monday);
  if (fridayClose === null || mondayOpen === null) return null;
  return { friday, monday, fridayClose, mondayOpen };
}

// The Monday whose weekend contains `nowSec` (Sat/Sun/Mon UTC date), else null.
export function mondayNear(nowSec: number): Ymd | null {
  const ymd = new Date(nowSec * 1000).toISOString().slice(0, 10);
  const wd = weekday(ymd);
  if (wd === 1) return ymd;
  if (wd === 0) return addDays(ymd, 1);
  if (wd === 6) return addDays(ymd, 2);
  return null;
}

export interface Bar {
  date: Ymd;
  open: number;
  close: number;
}

// Friday -> Monday pairs taken from the reference bars themselves. A pair is kept only when
// the bars are consecutive and the calendar agrees both days are trading days.
export function pairsFromBars<B extends Bar>(bars: B[]): { friday: B; monday: B }[] {
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const out: { friday: B; monday: B }[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const fri = sorted[i]!;
    const mon = sorted[i + 1]!;
    if (addDays(fri.date, 3) !== mon.date || weekday(fri.date) !== 5) continue;
    if (!weekendForMonday(mon.date)) continue;
    out.push({ friday: fri, monday: mon });
  }
  return out;
}
