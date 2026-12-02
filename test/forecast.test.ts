import { describe, expect, it } from 'vitest';
import { weekendForMonday } from '../src/core/calendar';
import { confidence, dueSlots, slotTimes } from '../src/core/forecast';
import { impliedGap, priceAt, realGap } from '../src/core/gap';
import { scoreForecast } from '../src/core/score';

const t = (s: string) => Date.parse(s) / 1000;

describe('gap', () => {
  it('implied gap = token now / token at Friday close - 1', () => {
    expect(impliedGap(102, 100)).toBeCloseTo(0.02);
    expect(realGap(99, 100)).toBeCloseTo(-0.01);
  });
  it('rejects non-positive prices', () => {
    expect(() => impliedGap(1, 0)).toThrow();
  });
  it('priceAt takes the last point at or before ts, within the stale limit', () => {
    const s: [number, number][] = [
      [t('2026-12-04T19:00:00Z'), 10],
      [t('2026-12-04T20:00:00Z'), 11],
      [t('2026-12-04T22:00:00Z'), 12],
    ];
    expect(priceAt(s, t('2026-12-04T21:00:00Z'))).toBe(11);
    expect(priceAt(s, t('2026-12-04T18:00:00Z'))).toBeNull();
    expect(priceAt(s, t('2026-12-05T03:00:00Z'))).toBeNull(); // 5h stale
    expect(priceAt(s, t('2026-12-05T03:00:00Z'), 6 * 3600)).toBe(12);
  });
});

describe('forecast slots', () => {
  const w = weekendForMonday('2026-12-07')!;
  it('places slots at Sun 12:00, Mon 00:00, Mon 06:00 UTC and 60 min before the open', () => {
    const s = slotTimes(w);
    expect(new Date(s.sun12 * 1000).toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(new Date(s.mon00 * 1000).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(new Date(s.mon06 * 1000).toISOString()).toBe('2026-12-07T06:00:00.000Z');
    expect(new Date(s.pre60 * 1000).toISOString()).toBe('2026-12-07T13:30:00.000Z');
  });
  it('a slot is due from its time until the grace period ends', () => {
    expect(dueSlots(w, t('2026-12-06T11:59:00Z'), new Set())).toEqual([]);
    expect(dueSlots(w, t('2026-12-06T12:00:00Z'), new Set())).toEqual(['sun12']);
    expect(dueSlots(w, t('2026-12-06T13:30:00Z'), new Set())).toEqual(['sun12']);
    expect(dueSlots(w, t('2026-12-06T14:00:00Z'), new Set())).toEqual([]);
  });
  it('an already logged slot is never due again', () => {
    expect(dueSlots(w, t('2026-12-06T12:30:00Z'), new Set(['sun12']))).toEqual([]);
  });
  it('nothing is due at or after the open', () => {
    expect(dueSlots(w, t('2026-12-07T14:30:00Z'), new Set())).toEqual([]);
    expect(dueSlots(w, t('2026-12-07T14:00:00Z'), new Set())).toEqual(['pre60']);
  });
});

describe('confidence', () => {
  it('deep liquidity close to the open is high', () => {
    expect(confidence({ depthUsd: 60_000, leadMinutes: 510, priceAgeSec: 600 })).toBe('high');
  });
  it('thin liquidity far from the open is low', () => {
    expect(confidence({ depthUsd: 2_000, leadMinutes: 1590, priceAgeSec: 600 })).toBe('low');
  });
  it('mixed inputs are medium', () => {
    expect(confidence({ depthUsd: 60_000, leadMinutes: 1590, priceAgeSec: 600 })).toBe('medium');
  });
  it('depth under $10k is low even right before the open', () => {
    expect(confidence({ depthUsd: 66, leadMinutes: 510, priceAgeSec: 600 })).toBe('low');
  });
  it('a stale price or unknown depth is low', () => {
    expect(confidence({ depthUsd: 60_000, leadMinutes: 60, priceAgeSec: 3 * 3600 })).toBe('low');
    expect(confidence({ depthUsd: null, leadMinutes: 60, priceAgeSec: 60 })).toBe('low');
  });
});

describe('scoreForecast', () => {
  it('error is implied minus real', () => {
    const s = scoreForecast(0.02, 0.015);
    expect(s.error).toBeCloseTo(0.005);
    expect(s.absError).toBeCloseTo(0.005);
    expect(s.directionHit).toBe(true);
  });
  it('direction is only judged when the real gap exceeds 1%', () => {
    expect(scoreForecast(0.02, 0.004).directionHit).toBeNull();
    expect(scoreForecast(0.02, -0.012).directionHit).toBe(false);
  });
});
