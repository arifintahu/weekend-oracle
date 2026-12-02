import { describe, expect, it } from 'vitest';
import { openDb } from '../src/core/db';
import { logForecasts, scoreForecasts } from '../src/core/jobs';

const t = (s: string) => Date.parse(s) / 1000;

async function seed() {
  const db = openDb(':memory:');
  const exec = (sql: string, ...v: unknown[]) =>
    db
      .prepare(sql)
      .bind(...v)
      .run();
  await exec(`INSERT INTO stocks VALUES ('tesla','tsla','Tesla','stock','TSLA',0)`);
  await exec(
    `INSERT INTO tokens VALUES ('tesla-xstock','tesla','xstocks-ecosystem','XsMint','tslax','Tesla xStock')`,
  );
  await exec('INSERT INTO prices VALUES (?,?,?)', 'tesla-xstock', t('2026-12-04T20:30:00Z'), 99);
  await exec('INSERT INTO prices VALUES (?,?,?)', 'tesla-xstock', t('2026-12-04T21:00:00Z'), 100);
  await exec('INSERT INTO prices VALUES (?,?,?)', 'tesla-xstock', t('2026-12-06T11:45:00Z'), 102);
  await exec(
    'INSERT INTO liquidity VALUES (?,?,?,?,?)',
    'tesla-xstock',
    t('2026-12-06T11:00:00Z'),
    1e6,
    5e6,
    60_000,
  );
  return db;
}

describe('forecast log and scoring (SQLite)', () => {
  it('logs the Sunday forecast once, refuses edits, and scores it after the open', async () => {
    const db = await seed();
    expect(await logForecasts(db, t('2026-12-06T12:00:00Z'))).toBe('sun12: 1 forecasts');
    expect(await logForecasts(db, t('2026-12-06T12:30:00Z'))).toBe('nothing due');

    const f = await db
      .prepare('SELECT slot, lead_minutes, implied_gap, confidence FROM forecasts')
      .first<{ slot: string; lead_minutes: number; implied_gap: number; confidence: string }>();
    expect(f).toMatchObject({ slot: 'sun12', lead_minutes: 1590, confidence: 'medium' });
    expect(f!.implied_gap).toBeCloseTo(0.02);

    await expect(db.prepare('UPDATE forecasts SET implied_gap = 0').run()).rejects.toThrow(
      /append-only/,
    );
    await expect(db.prepare('DELETE FROM forecasts').run()).rejects.toThrow(/append-only/);

    expect(await scoreForecasts(db, t('2026-12-07T23:00:00Z'))).toBe('0/1 scored'); // no bars yet
    await db
      .prepare(
        `INSERT INTO ref_bars VALUES ('TSLA','2026-12-04',90,100,'test',0),
                                     ('TSLA','2026-12-07',103,104,'test',0)`,
      )
      .run();
    expect(await scoreForecasts(db, t('2026-12-07T23:00:00Z'))).toBe('1/1 scored');
    const s = await db
      .prepare('SELECT real_gap, error, direction_hit FROM scores')
      .first<{ real_gap: number; error: number; direction_hit: number }>();
    expect(s!.real_gap).toBeCloseTo(0.03);
    expect(s!.error).toBeCloseTo(-0.01);
    expect(s!.direction_hit).toBe(1);
  });

  it('batch rolls back on error', async () => {
    const db = await seed();
    await expect(
      db.batch([
        db.prepare(`INSERT INTO runs (started_at, task, ok) VALUES (1, 'a', 1)`),
        db.prepare('INSERT INTO nope VALUES (1)'),
      ]),
    ).rejects.toThrow();
    expect(await db.prepare('SELECT COUNT(*) AS n FROM runs').first()).toEqual({ n: 0 });
  });
});
