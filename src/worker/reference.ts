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
    if (!key) throw new Error('AV_API_KEY is not set');
  }

  async dailyBars(symbol: string): Promise<Bar[]> {
    const url =
      'https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&outputsize=compact' +
      `&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(this.key)}`;
    this.calls++;
    const res = await this.fetchFn(url);
    if (!res.ok) throw new Error(`Alpha Vantage ${res.status} for ${symbol}`);
    return parseAlphaVantageDaily(await res.json(), symbol, this.key);
  }
}

// `secret` is scrubbed from the reply text, which ends up in the run log.
export function parseAlphaVantageDaily(body: unknown, symbol: string, secret = ''): Bar[] {
  const series = (body as Record<string, unknown>)['Time Series (Daily)'] as
    Record<string, Record<string, string>> | undefined;
  if (!series) {
    // rate limit and error replies come back as 200 with Note / Information / Error Message
    const b = body as Record<string, unknown>;
    let msg = String(b['Note'] ?? b['Information'] ?? b['Error Message'] ?? 'no message');
    if (secret) msg = msg.replaceAll(secret, '<key>');
    throw new Error(`Alpha Vantage returned no series for ${symbol}: ${msg.slice(0, 200)}`);
  }
  const bars: Bar[] = [];
  for (const [date, v] of Object.entries(series)) {
    const open = Number(v['1. open']);
    const close = Number(v['4. close']);
    if (open > 0 && close > 0) bars.push({ date, open, close });
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date));
}
