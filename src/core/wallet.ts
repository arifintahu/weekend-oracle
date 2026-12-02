// Read-only wallet view: which tracked tokenized stocks a Solana wallet holds, and what the
// weekend price implies for each at Monday's open. Only derived numbers leave the server.
import type { LiveToken } from './views';

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s: string) => BASE58.test(s);

// The fields we use from GET /onchain/wallets/{address}/balances
export interface Balance {
  address: string; // mint
  coingecko_coin_id: string | null;
  balance: string;
  value_usd: string | null;
}

export interface Holding {
  token: string;
  symbol: string;
  stockName: string;
  issuer: string;
  amount: number;
  valueUsd: number;
  implied: number | null;
  real: number | null;
  expectedUsd: number | null; // valueUsd × implied gap
  confidence: LiveToken['confidence'];
}

export interface WalletMatch {
  holdings: Holding[];
  totalValueUsd: number;
  coveredValueUsd: number; // value of holdings that have an implied gap
  expectedUsd: number; // sum of expected moves where known
}

export function matchHoldings(balances: Balance[], tokens: LiveToken[]): WalletMatch {
  const byId = new Map(tokens.map((t) => [t.token, t]));
  const holdings: Holding[] = [];
  for (const b of balances) {
    const t = b.coingecko_coin_id ? byId.get(b.coingecko_coin_id) : undefined;
    const valueUsd = Number(b.value_usd ?? 0);
    if (!t || !(valueUsd >= 0.01)) continue;
    holdings.push({
      token: t.token,
      symbol: t.symbol,
      stockName: t.stockName,
      issuer: t.issuer,
      amount: Number(b.balance),
      valueUsd,
      implied: t.implied,
      real: t.real,
      expectedUsd: t.implied === null ? null : valueUsd * t.implied,
      confidence: t.confidence,
    });
  }
  holdings.sort((a, b) => b.valueUsd - a.valueUsd);
  const known = holdings.filter((h) => h.expectedUsd !== null);
  return {
    holdings,
    totalValueUsd: holdings.reduce((s, h) => s + h.valueUsd, 0),
    coveredValueUsd: known.reduce((s, h) => s + h.valueUsd, 0),
    expectedUsd: known.reduce((s, h) => s + h.expectedUsd!, 0),
  };
}
