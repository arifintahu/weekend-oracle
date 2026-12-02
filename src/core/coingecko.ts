// CoinGecko Pro API client. Server-side only: the key is sent as a header and never logged.
import type { Balance } from './wallet';

const BASE = 'https://pro-api.coingecko.com/api/v3';

export const ISSUERS = [
  'xstocks-ecosystem',
  'ondo-tokenized-assets',
  'backpack-securities-ecosystem',
] as const;
export type Issuer = (typeof ISSUERS)[number];

export interface SolanaToken {
  id: string;
  symbol: string;
  name: string;
  issuer: Issuer;
  mint: string;
}

export interface Rwa {
  id: string;
  symbol: string;
  name: string;
  assetType: string;
  tokens: SolanaToken[];
}

export interface PoolStats {
  mint: string;
  reserveUsd: number | null;
  volume24hUsd: number | null;
}

type Fetch = typeof fetch;

export class CoinGecko {
  calls = 0;
  constructor(
    private readonly key: string,
    private readonly fetchFn: Fetch = (i, init) => fetch(i, init),
  ) {
    if (!key) throw new Error('CG_API_KEY is not set');
  }

  async get<T>(path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      this.calls++;
      const res = await this.fetchFn(BASE + path, {
        headers: { 'x-cg-pro-api-key': this.key, accept: 'application/json' },
      });
      if (res.status === 429 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${path.split('?')[0]}`);
      return (await res.json()) as T;
    }
  }

  async rwa(id: string): Promise<Rwa> {
    const d = await this.get<{
      id: string;
      symbol: string;
      name: string;
      asset_type: string;
      tokens?: {
        id: string;
        symbol: string;
        name: string;
        platforms?: Record<string, string>;
        issuer_details?: { id: string };
      }[];
    }>(`/rwas/${encodeURIComponent(id)}?tokens=true`);
    const tokens: SolanaToken[] = [];
    for (const t of d.tokens ?? []) {
      const mint = t.platforms?.solana;
      const issuer = t.issuer_details?.id as Issuer | undefined;
      if (mint && issuer && ISSUERS.includes(issuer)) {
        tokens.push({ id: t.id, symbol: t.symbol, name: t.name, issuer, mint });
      }
    }
    return { id: d.id, symbol: d.symbol, name: d.name, assetType: d.asset_type, tokens };
  }

  // Latest USD price per coin id, with CoinGecko's last-update time (UTC seconds).
  async prices(ids: string[]): Promise<Map<string, { price: number; ts: number }>> {
    const out = new Map<string, { price: number; ts: number }>();
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const d = await this.get<Record<string, { usd?: number; last_updated_at?: number }>>(
        `/simple/price?vs_currencies=usd&include_last_updated_at=true&ids=${chunk.join(',')}`,
      );
      for (const [id, v] of Object.entries(d)) {
        if (v.usd && v.last_updated_at) out.set(id, { price: v.usd, ts: v.last_updated_at });
      }
    }
    return out;
  }

  // Hourly [UTC seconds, price] points, weekends included.
  async hourly(id: string, days = 90): Promise<[number, number][]> {
    const d = await this.get<{ prices: [number, number][] }>(
      `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}&interval=hourly`,
    );
    return d.prices.map(([ms, p]) => [Math.floor(ms / 1000), p]);
  }

  // Solana onchain token stats (all pools of the mint), 30 mints per call.
  async poolStats(mints: string[]): Promise<PoolStats[]> {
    const out: PoolStats[] = [];
    for (let i = 0; i < mints.length; i += 30) {
      const d = await this.get<{
        data: {
          attributes: {
            address: string;
            total_reserve_in_usd: string | null;
            volume_usd?: { h24?: string | null };
          };
        }[];
      }>(`/onchain/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(',')}`);
      for (const { attributes: a } of d.data) {
        out.push({
          mint: a.address,
          reserveUsd: num(a.total_reserve_in_usd),
          volume24hUsd: num(a.volume_usd?.h24),
        });
      }
    }
    return out;
  }

  // Cost to move each Solana mint's price 2% (mean of up and down), summed over its live
  // markets. Markets flagged stale or anomalous are ignored.
  async depth(rwaId: string, mints: string[]): Promise<Map<string, number>> {
    const byUpper = new Map(mints.map((m) => [m.toUpperCase(), m]));
    const d = await this.get<{
      tickers: {
        base: string;
        cost_to_move_up_usd?: number | null;
        cost_to_move_down_usd?: number | null;
        is_stale?: boolean;
        is_anomaly?: boolean;
      }[];
    }>(`/rwas/${encodeURIComponent(rwaId)}/tickers?depth=true`);
    const out = new Map<string, number>();
    for (const t of d.tickers) {
      const mint = byUpper.get(t.base.toUpperCase());
      if (!mint || t.is_stale || t.is_anomaly) continue;
      const up = t.cost_to_move_up_usd ?? 0;
      const down = t.cost_to_move_down_usd ?? 0;
      out.set(mint, (out.get(mint) ?? 0) + (up + down) / 2);
    }
    return out;
  }

  // A Solana wallet's top 100 holdings by value. The caller validates the address.
  async walletBalances(address: string): Promise<Balance[]> {
    const d = await this.get<{ data: { attributes: { balances: Balance[] } } }>(
      `/onchain/wallets/${encodeURIComponent(address)}/balances?networks=solana&per_page=100`,
    );
    return d.data.attributes.balances;
  }
}

function num(s: string | null | undefined): number | null {
  if (s === null || s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
