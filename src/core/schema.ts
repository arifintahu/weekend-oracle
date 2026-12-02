// SQLite schema, applied on every start (idempotent).
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS stocks (
  id TEXT PRIMARY KEY,          -- CoinGecko RWA id
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  ref_symbol TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens (
  id TEXT PRIMARY KEY,          -- CoinGecko coin id
  stock_id TEXT NOT NULL REFERENCES stocks(id),
  issuer TEXT NOT NULL,
  mint TEXT NOT NULL UNIQUE,    -- Solana SPL mint
  symbol TEXT NOT NULL,
  name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tokens_stock ON tokens(stock_id);

-- token prices, UTC seconds
CREATE TABLE IF NOT EXISTS prices (
  token_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  price REAL NOT NULL,
  PRIMARY KEY (token_id, ts)
) WITHOUT ROWID;

-- Solana liquidity snapshots: pool reserve and 24h volume, plus 2% depth from DEX tickers
CREATE TABLE IF NOT EXISTS liquidity (
  token_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  reserve_usd REAL,
  volume_24h_usd REAL,
  depth_usd REAL,
  PRIMARY KEY (token_id, ts)
) WITHOUT ROWID;

-- reference daily bars (official open and close)
CREATE TABLE IF NOT EXISTS ref_bars (
  symbol TEXT NOT NULL,
  date TEXT NOT NULL,
  open REAL NOT NULL,
  close REAL NOT NULL,
  source TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (symbol, date)
) WITHOUT ROWID;

-- Append-only forecast log. Rows are never updated or deleted (enforced by triggers).
CREATE TABLE IF NOT EXISTS forecasts (
  id INTEGER PRIMARY KEY,
  monday TEXT NOT NULL,          -- weekend id: the Monday date
  slot TEXT NOT NULL,            -- sun12 | mon00 | mon06 | pre60
  token_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  lead_minutes INTEGER NOT NULL,
  price_now REAL NOT NULL,
  price_at_friday_close REAL NOT NULL,
  implied_gap REAL NOT NULL,
  depth_usd REAL,
  confidence TEXT NOT NULL,
  UNIQUE (monday, slot, token_id)
);
CREATE TRIGGER IF NOT EXISTS forecasts_no_update BEFORE UPDATE ON forecasts
BEGIN SELECT RAISE(ABORT, 'forecasts are append-only'); END;
CREATE TRIGGER IF NOT EXISTS forecasts_no_delete BEFORE DELETE ON forecasts
BEGIN SELECT RAISE(ABORT, 'forecasts are append-only'); END;

CREATE TABLE IF NOT EXISTS scores (
  forecast_id INTEGER PRIMARY KEY REFERENCES forecasts(id),
  real_gap REAL NOT NULL,
  error REAL NOT NULL,
  abs_error REAL NOT NULL,
  direction_hit INTEGER,         -- 1 / 0 / NULL when |real gap| <= 1%
  ref_source TEXT NOT NULL,
  scored_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL,
  task TEXT NOT NULL,
  ok INTEGER NOT NULL,
  detail TEXT
);
`;
