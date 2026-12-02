import { describe, expect, it } from 'vitest';
import { isSolanaAddress, matchHoldings, type Balance } from '../src/core/wallet';
import type { LiveToken } from '../src/core/views';

const tok = (token: string, implied: number | null, extra: Partial<LiveToken> = {}): LiveToken => ({
  token,
  symbol: token.toUpperCase(),
  name: token,
  stock: 'tesla',
  stockName: 'Tesla',
  issuer: 'xstocks-ecosystem',
  implied,
  real: null,
  depthUsd: 50_000,
  confidence: 'high',
  ...extra,
});
const bal = (coinId: string | null, value: number, mint = 'Mint'): Balance => ({
  address: mint,
  coingecko_coin_id: coinId,
  balance: '1.5',
  value_usd: String(value),
});

describe('isSolanaAddress', () => {
  it('accepts base58 addresses of 32 to 44 characters', () => {
    expect(isSolanaAddress('S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS')).toBe(true);
  });
  it('rejects other strings', () => {
    for (const a of [
      '',
      'abc',
      '0x1234567890abcdef1234567890abcdef12345678',
      'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS/../x',
      'O0Il'.repeat(10),
    ])
      expect(isSolanaAddress(a)).toBe(false);
  });
});

describe('matchHoldings', () => {
  it('keeps only tracked tokenized stocks and computes the expected move', () => {
    const r = matchHoldings(
      [bal('tesla-xstock', 1000), bal('solana', 5000), bal(null, 10), bal('nvidia-xstock', 500)],
      [tok('tesla-xstock', 0.02), tok('nvidia-xstock', null, { stock: 'nvidia' })],
    );
    expect(r.holdings.map((h) => h.token)).toEqual(['tesla-xstock', 'nvidia-xstock']);
    expect(r.holdings[0]!.expectedUsd).toBeCloseTo(20);
    expect(r.holdings[1]!.expectedUsd).toBeNull(); // no implied gap yet
    expect(r.totalValueUsd).toBeCloseTo(1500);
    expect(r.expectedUsd).toBeCloseTo(20);
    expect(r.coveredValueUsd).toBeCloseTo(1000);
  });
  it('sorts by value and ignores dust under one cent', () => {
    const r = matchHoldings(
      [bal('a-x', 0.001), bal('b-x', 10), bal('c-x', 300)],
      [tok('a-x', 0.01), tok('b-x', 0.01), tok('c-x', -0.01)],
    );
    expect(r.holdings.map((h) => h.token)).toEqual(['c-x', 'b-x']);
    expect(r.expectedUsd).toBeCloseTo(-3 + 0.1);
  });
});
