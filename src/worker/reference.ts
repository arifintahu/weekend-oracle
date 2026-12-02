// Reference prices (official daily open and close) from a source outside CoinGecko.
// Swappable: anything implementing ReferenceSource works.

import type { Bar } from './calendar';

export interface ReferenceSource {
  readonly name: string;
  dailyBars(symbol: string): Promise<Bar[]>;
}

// Alpha Vantage TIME_SERIES_DAILY (free tier: 25 requests/day). The key is a query
// parameter, so the URL is never put in errors or logs.
export class AlphaVantage implements ReferenceSource {
  readonly name = 'alphavantage';
  calls = 0;
  constructor(
    private readonly key: string,
    private readonly fetchFn: typeof fetch = (i, init) => fetch(i, init),
  ) {
    if (!key) throw new Error('ALPHAVANTAGE_API_KEY is not set');
  }

  async dailyBars(symbol: string): Promise<Bar[]> {
    const url =
      'https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&outputsize=compact' +
      `&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(this.key)}`;
    this.calls++;
    const res = await this.fetchFn(url);
    if (!res.ok) throw new Error(`Alpha Vantage ${res.status} for ${symbol}`);
    return parseAlphaVantageDaily(await res.json(), symbol);
  }
}

export function parseAlphaVantageDaily(body: unknown, symbol: string): Bar[] {
  const series = (body as Record<string, unknown>)['Time Series (Daily)'] as
    Record<string, Record<string, string>> | undefined;
  if (!series) {
    // rate limit and error replies come back as 200 with Note / Information / Error Message
    throw new Error(`Alpha Vantage returned no series for ${symbol}`);
  }
  const bars: Bar[] = [];
  for (const [date, v] of Object.entries(series)) {
    const open = Number(v['1. open']);
    const close = Number(v['4. close']);
    if (open > 0 && close > 0) bars.push({ date, open, close });
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date));
}
