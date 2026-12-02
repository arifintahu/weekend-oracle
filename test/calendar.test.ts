import { describe, expect, it } from 'vitest';
import {
  etToUtc,
  isTradingDay,
  pairsFromBars,
  sessionClose,
  sessionOpen,
  weekendForMonday,
} from '../src/worker/calendar';

const iso = (sec: number) => new Date(sec * 1000).toISOString();

describe('etToUtc (US Eastern DST)', () => {
  it('uses EDT before the first Sunday of November', () => {
    expect(iso(etToUtc('2026-10-30', 16, 0))).toBe('2026-10-30T20:00:00.000Z');
  });
  it('uses EST after DST ends (1 Nov 2026)', () => {
    expect(iso(etToUtc('2026-11-02', 9, 30))).toBe('2026-11-02T14:30:00.000Z');
  });
  it('switches to EDT on the second Sunday of March', () => {
    expect(iso(etToUtc('2026-03-06', 16, 0))).toBe('2026-03-06T21:00:00.000Z');
    expect(iso(etToUtc('2026-03-09', 9, 30))).toBe('2026-03-09T13:30:00.000Z');
  });
});

describe('trading days and sessions', () => {
  it('weekends and NYSE holidays are closed', () => {
    expect(isTradingDay('2026-12-05')).toBe(false); // Saturday
    expect(isTradingDay('2026-11-26')).toBe(false); // Thanksgiving
    expect(isTradingDay('2026-04-03')).toBe(false); // Good Friday
    expect(isTradingDay('2026-12-04')).toBe(true);
  });
  it('early close on the day after Thanksgiving is 13:00 ET', () => {
    expect(iso(sessionClose('2026-11-27')!)).toBe('2026-11-27T18:00:00.000Z');
  });
  it('closed days have no session', () => {
    expect(sessionOpen('2026-12-25')).toBeNull();
    expect(sessionClose('2026-12-25')).toBeNull();
  });
  it('refuses dates outside the holiday table', () => {
    expect(() => isTradingDay('2030-01-02')).toThrow();
  });
});

describe('weekendForMonday', () => {
  it('pairs Fri 4 Dec close with Mon 7 Dec open', () => {
    const w = weekendForMonday('2026-12-07')!;
    expect(w.friday).toBe('2026-12-04');
    expect(iso(w.fridayClose)).toBe('2026-12-04T21:00:00.000Z');
    expect(iso(w.mondayOpen)).toBe('2026-12-07T14:30:00.000Z');
  });
  it('handles a weekend that spans the DST change', () => {
    const w = weekendForMonday('2026-11-02')!;
    expect(iso(w.fridayClose)).toBe('2026-10-30T20:00:00.000Z');
    expect(iso(w.mondayOpen)).toBe('2026-11-02T14:30:00.000Z');
  });
  it('uses the early close on Black Friday', () => {
    expect(iso(weekendForMonday('2026-11-30')!.fridayClose)).toBe('2026-11-27T18:00:00.000Z');
  });
  it('skips weekends where Monday or Friday is a holiday', () => {
    expect(weekendForMonday('2026-01-19')).toBeNull(); // MLK day
    expect(weekendForMonday('2026-04-06')).toBeNull(); // after Good Friday
  });
  it('rejects non-Mondays', () => {
    expect(weekendForMonday('2026-12-08')).toBeNull();
  });
});

describe('pairsFromBars', () => {
  const bar = (date: string) => ({ date, open: 1, close: 1 });
  it('keeps only consecutive Friday to Monday bars', () => {
    const pairs = pairsFromBars([
      bar('2026-12-03'),
      bar('2026-12-04'),
      bar('2026-12-07'),
      bar('2026-12-08'),
    ]);
    expect(pairs.map((p) => [p.friday.date, p.monday.date])).toEqual([
      ['2026-12-04', '2026-12-07'],
    ]);
  });
  it('drops a pair when the Monday bar is missing', () => {
    expect(pairsFromBars([bar('2026-01-16'), bar('2026-01-20')])).toEqual([]);
  });
  it('drops a pair when the reference data disagrees with the calendar', () => {
    // a bar on Good Friday means the source or the table is wrong; do not score it
    expect(pairsFromBars([bar('2026-04-03'), bar('2026-04-06')])).toEqual([]);
  });
  it('sorts unsorted input', () => {
    expect(pairsFromBars([bar('2026-12-07'), bar('2026-12-04')])).toHaveLength(1);
  });
});
