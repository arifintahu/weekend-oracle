// US-listed stocks and ETFs with Solana tokens from xStocks, Ondo or Backpack.
// Pre-IPO names (SpaceX, Anthropic) and non-US listings are left out: they have no Monday open.
// `ref` is the reference-source ticker; SPY is the market-factor control.
export const UNIVERSE: readonly { rwa: string; ref: string }[] = [
  { rwa: 'spdr-s-p-500-etf-trust', ref: 'SPY' },
  { rwa: 'invesco-qqq-etf', ref: 'QQQ' },
  { rwa: 'tesla', ref: 'TSLA' },
  { rwa: 'nvidia', ref: 'NVDA' },
  { rwa: 'apple', ref: 'AAPL' },
  { rwa: 'microsoft', ref: 'MSFT' },
  { rwa: 'alphabet-class-a', ref: 'GOOGL' },
  { rwa: 'amazon', ref: 'AMZN' },
  { rwa: 'meta-platforms', ref: 'META' },
  { rwa: 'broadcom', ref: 'AVGO' },
  { rwa: 'amd', ref: 'AMD' },
  { rwa: 'micron-technology', ref: 'MU' },
  { rwa: 'palantir-technologies', ref: 'PLTR' },
  { rwa: 'netflix', ref: 'NFLX' },
  { rwa: 'microstrategy', ref: 'MSTR' },
  { rwa: 'coinbase', ref: 'COIN' },
  { rwa: 'circle-internet-group', ref: 'CRCL' },
  { rwa: 'robinhood-markets', ref: 'HOOD' },
  { rwa: 'berkshire-hathaway', ref: 'BRK.B' },
  { rwa: 'costco', ref: 'COST' },
  { rwa: 'coca-cola', ref: 'KO' },
  { rwa: 'eli-lilly', ref: 'LLY' },
];
