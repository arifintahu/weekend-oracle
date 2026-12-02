import { describe, expect, it } from 'vitest';
import { parseAlphaVantageDaily } from '../src/worker/reference';

describe('parseAlphaVantageDaily', () => {
  it('parses and sorts daily bars', () => {
    const bars = parseAlphaVantageDaily(
      {
        'Time Series (Daily)': {
          '2026-12-01': { '1. open': '244.11', '4. close': '246.54' },
          '2026-11-30': { '1. open': '247.00', '4. close': '245.24' },
        },
      },
      'IBM',
    );
    expect(bars).toEqual([
      { date: '2026-11-30', open: 247, close: 245.24 },
      { date: '2026-12-01', open: 244.11, close: 246.54 },
    ]);
  });
  it('throws on a rate-limit reply instead of returning no bars', () => {
    expect(() => parseAlphaVantageDaily({ Information: 'limit reached' }, 'IBM')).toThrow(
      /IBM: limit reached/,
    );
  });
});
