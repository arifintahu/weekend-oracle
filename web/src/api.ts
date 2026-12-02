import { useEffect, useState } from 'react';

// Shapes of the API's JSON (src/core/views.ts, src/core/backtest.ts).
export type Slot = 'sun12' | 'mon00' | 'mon06' | 'pre60';
export type Confidence = 'high' | 'medium' | 'low';

export interface Weekend {
  friday: string;
  monday: string;
  fridayClose: number;
  mondayOpen: number;
}

export interface LiveToken {
  token: string;
  symbol: string;
  name: string;
  stock: string;
  stockName: string;
  issuer: string;
  implied: number | null;
  real: number | null;
  depthUsd: number | null;
  confidence: Confidence | null;
}

export interface Live {
  now: number;
  inProgress: boolean;
  weekend: Weekend;
  next: Weekend | null;
  readAt: number;
  checkpoints: { slot: Slot; at: number; logged: boolean }[];
  tokens: LiveToken[];
  tape: { token: string; points: [number, number][] } | null;
}

export interface Metrics {
  n: number;
  weekends: number;
  corr: number | null;
  mae: number;
  maeZero: number;
  hit: number | null;
  hitN: number;
  corrCI?: [number, number] | null;
  hitCI?: [number, number] | null;
}

export interface Backtest {
  weekends: { count: number; first: string | null; last: string | null };
  samples: number;
  summary: {
    slots: { slot: Slot; leadHours: number; raw: Metrics; minusMarket: Metrics }[];
    issuers: { issuer: string; slot: Slot; raw: Metrics }[];
  };
}

export type Loadable<T> = { state: 'loading' } | { state: 'error' } | { state: 'ok'; data: T };

export function useApi<T>(path: string): Loadable<T> {
  const [v, setV] = useState<Loadable<T>>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    fetch(path)
      .then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => live && setV({ state: 'ok', data }))
      .catch(() => live && setV({ state: 'error' }));
    return () => {
      live = false;
    };
  }, [path]);
  return v;
}

export const ISSUERS: Record<string, string> = {
  'xstocks-ecosystem': 'xStocks',
  'ondo-tokenized-assets': 'Ondo',
  'backpack-securities-ecosystem': 'Backpack',
};

export const SLOT_LABEL: Record<Slot, string> = {
  sun12: 'Sun 12:00',
  mon00: 'Mon 00:00',
  mon06: 'Mon 06:00',
  pre60: 'Open −60m',
};

export const pct = (x: number, digits = 2) => `${(x * 100).toFixed(digits)}%`;
export const signedPct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(2)}%`;
export const usd = (x: number) =>
  x >= 1e6
    ? `$${(x / 1e6).toFixed(1)}M`
    : x >= 1e3
      ? `$${Math.round(x / 1e3)}k`
      : `$${Math.round(x)}`;

export function utc(sec: number, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }).format(sec * 1000);
}
