import { describe, expect, it } from 'vitest';
import { openDb } from '../src/core/db';
import { scorecardView } from '../src/core/scorecard';
import { limiter, ttlCache } from '../src/node/limit';

describe('scorecardView', () => {
  it('groups forecasts by weekend and slot and scores only what has a real gap', async () => {
    const db = openDb(':memory:');
    const run = (sql: string) => db.prepare(sql).run();
    await run(`INSERT INTO stocks VALUES ('tesla','tsla','Tesla','stock','TSLA',0)`);
    await run(
      `INSERT INTO tokens VALUES ('tesla-xstock','tesla','xstocks-ecosystem','M1','tslax','Tesla xStock'),
                                 ('tesla-ondo','tesla','ondo-tokenized-assets','M2','tslaon','Tesla Ondo')`,
    );
    await run(
      `INSERT INTO forecasts (monday, slot, token_id, created_at, lead_minutes, price_now,
         price_at_friday_close, implied_gap, depth_usd, confidence) VALUES
       ('2026-12-07','sun12','tesla-xstock',100,1590,102,100,0.02,60000,'medium'),
       ('2026-12-07','sun12','tesla-ondo',100,1590,101,100,0.01,NULL,'low'),
       ('2026-12-07','mon06','tesla-xstock',200,510,103,100,0.03,60000,'high'),
       ('2026-11-30','mon06','tesla-xstock',50,510,99,100,-0.01,60000,'high')`,
    );
    await run(
      `INSERT INTO scores VALUES (1, 0.025, -0.005, 0.005, 1, 'test', 300),
                                 (2, 0.025, -0.015, 0.015, 0, 'test', 300)`,
    );

    const sc = await scorecardView(db);
    expect(sc.totals).toEqual({ forecasts: 4, scored: 2, weekends: 2 });
    expect(sc.weekends.map((w) => w.monday)).toEqual(['2026-12-07', '2026-11-30']);
    const w = sc.weekends[0]!;
    const sun = w.slots.find((s) => s.slot === 'sun12')!;
    expect(sun).toMatchObject({ logged: 2, scored: 2 });
    expect(sun.metrics!.mae).toBeCloseTo(0.01);
    expect(w.slots.find((s) => s.slot === 'mon06')).toMatchObject({
      logged: 1,
      scored: 0,
      metrics: null,
    });
    expect(w.forecasts[0]).toMatchObject({ symbol: 'TSLAON', directionHit: false });
  });

  it('is empty before the first forecast', async () => {
    expect(await scorecardView(openDb(':memory:'))).toEqual({
      totals: { forecasts: 0, scored: 0, weekends: 0 },
      weekends: [],
    });
  });
});

describe('limiter', () => {
  it('caps each IP per minute and everyone per hour', () => {
    const allow = limiter({ perIpPerMinute: 2, globalPerHour: 3 });
    expect([allow('a', 0), allow('a', 1), allow('a', 2)]).toEqual([true, true, false]);
    expect(allow('a', 61_000)).toBe(true); // window moved
    expect(allow('b', 61_001)).toBe(false); // global cap of 3 reached
    expect(allow('b', 3_600_001)).toBe(true);
  });
});

describe('ttlCache', () => {
  it('expires entries and evicts the oldest when full', () => {
    const c = ttlCache<number>(1000, 2);
    c.set('a', 1, 0);
    c.set('b', 2, 0);
    c.set('c', 3, 0);
    expect(c.get('a', 10)).toBeUndefined();
    expect(c.get('c', 10)).toBe(3);
    expect(c.get('c', 2000)).toBeUndefined();
  });
});
