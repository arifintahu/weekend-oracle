// Live scorecard: the append-only forecast log, grouped by weekend and checkpoint, with each
// forecast's score once the real Monday gap is known.
import { metrics, type Metrics, type Sample } from './backtest';
import type { Db } from './db';
import { SLOTS, type Slot } from './forecast';

export interface ForecastRow {
  id: number;
  slot: Slot;
  token: string;
  symbol: string;
  issuer: string;
  createdAt: number;
  leadMinutes: number;
  implied: number;
  confidence: string;
  real: number | null;
  error: number | null;
  directionHit: boolean | null;
}

export interface ScorecardWeekend {
  monday: string;
  slots: { slot: Slot; logged: number; scored: number; metrics: Metrics | null }[];
  forecasts: ForecastRow[];
}

export interface Scorecard {
  totals: { forecasts: number; scored: number; weekends: number };
  weekends: ScorecardWeekend[];
}

export async function scorecardView(db: Db, maxWeekends = 8): Promise<Scorecard> {
  const rows = (
    await db
      .prepare(
        `SELECT f.id, f.monday, f.slot, f.token_id, t.symbol, t.issuer, t.stock_id, f.created_at,
                f.lead_minutes, f.implied_gap, f.confidence, s.real_gap, s.error, s.direction_hit
         FROM forecasts f JOIN tokens t ON t.id = f.token_id
         LEFT JOIN scores s ON s.forecast_id = f.id
         WHERE f.monday IN (SELECT DISTINCT monday FROM forecasts ORDER BY monday DESC LIMIT ?)
         ORDER BY f.monday DESC, f.created_at, t.symbol`,
      )
      .bind(maxWeekends)
      .all<{
        id: number;
        monday: string;
        slot: Slot;
        token_id: string;
        symbol: string;
        issuer: string;
        stock_id: string;
        created_at: number;
        lead_minutes: number;
        implied_gap: number;
        confidence: string;
        real_gap: number | null;
        error: number | null;
        direction_hit: number | null;
      }>()
  ).results;

  const weekends: ScorecardWeekend[] = [...Map.groupBy(rows, (r) => r.monday)].map(
    ([monday, rs]) => ({
      monday,
      slots: SLOTS.map((slot) => {
        const inSlot = rs.filter((r) => r.slot === slot);
        const scored: Sample[] = inSlot
          .filter((r) => r.real_gap !== null)
          .map((r) => ({
            weekend: monday,
            token: r.token_id,
            issuer: r.issuer,
            stock: r.stock_id,
            slot,
            leadHours: r.lead_minutes / 60,
            implied: r.implied_gap,
            real: r.real_gap!,
          }));
        return {
          slot,
          logged: inSlot.length,
          scored: scored.length,
          metrics: scored.length ? metrics(scored) : null,
        };
      }),
      forecasts: rs.map((r) => ({
        id: r.id,
        slot: r.slot,
        token: r.token_id,
        symbol: r.symbol.toUpperCase(),
        issuer: r.issuer,
        createdAt: r.created_at,
        leadMinutes: r.lead_minutes,
        implied: r.implied_gap,
        confidence: r.confidence,
        real: r.real_gap,
        error: r.error,
        directionHit: r.direction_hit === null ? null : r.direction_hit === 1,
      })),
    }),
  );

  return {
    totals: {
      forecasts: rows.length,
      scored: rows.filter((r) => r.real_gap !== null).length,
      weekends: weekends.length,
    },
    weekends,
  };
}
