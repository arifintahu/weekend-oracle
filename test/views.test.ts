import { describe, expect, it } from 'vitest';
import { liveWeekend } from '../src/core/views';

const t = (s: string) => Date.parse(s) / 1000;

describe('liveWeekend', () => {
  it('on a weekday shows the last finished weekend', () => {
    const r = liveWeekend(t('2026-12-02T10:00:00Z'));
    expect(r.weekend.monday).toBe('2026-11-30');
    expect(r.inProgress).toBe(false);
  });
  it('Friday before the close is still the previous weekend', () => {
    expect(liveWeekend(t('2026-12-04T20:59:00Z')).weekend.monday).toBe('2026-11-30');
  });
  it('from Friday close to Monday open the weekend is in progress', () => {
    for (const now of ['2026-12-04T21:00:00Z', '2026-12-06T12:00:00Z', '2026-12-07T14:29:00Z']) {
      const r = liveWeekend(t(now));
      expect(r.weekend.monday).toBe('2026-12-07');
      expect(r.inProgress).toBe(true);
    }
  });
  it('after the Monday open it is finished', () => {
    const r = liveWeekend(t('2026-12-07T14:30:00Z'));
    expect(r.weekend.monday).toBe('2026-12-07');
    expect(r.inProgress).toBe(false);
  });
});
