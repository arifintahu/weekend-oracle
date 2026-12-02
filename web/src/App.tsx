import { useEffect, useState, type MouseEvent } from 'react';
import { BacktestPage } from './pages/Backtest';
import { LivePage } from './pages/Live';
import { ScorecardPage } from './pages/Scorecard';
import { WalletPage } from './pages/Wallet';

const PAGES = [
  { path: '/', label: 'Live', title: 'Live', Page: LivePage },
  { path: '/backtest', label: 'Backtest', title: 'Backtest', Page: BacktestPage },
  { path: '/scorecard', label: 'Scorecard', title: 'Scorecard', Page: ScorecardPage },
  { path: '/wallet', label: 'My wallet', title: 'My wallet', Page: WalletPage },
];

function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  const go = (e: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (to !== location.pathname) history.pushState(null, '', to);
    setPath(to);
    scrollTo(0, 0);
    document.getElementById('main')?.focus();
  };
  return { path, go };
}

export function App() {
  const { path, go } = usePath();
  const page = PAGES.find((p) => p.path === path) ?? PAGES[0]!;
  useEffect(() => {
    document.title = `${page.title} · Weekend Oracle`;
  }, [page]);

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="wrap topbar-row">
          <a className="brand" href="/" onClick={(e) => go(e, '/')}>
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="13" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M17.5 6.5a8 8 0 1 0 0 15a6.2 6.2 0 1 1 0-15z" fill="currentColor" />
            </svg>
            <span>Weekend Oracle</span>
          </a>
          <nav aria-label="Main" className="nav">
            {PAGES.map((p) => (
              <a
                key={p.path}
                href={p.path}
                onClick={(e) => go(e, p.path)}
                aria-current={p === page ? 'page' : undefined}
              >
                {p.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="wrap">
        <page.Page />
      </main>

      <footer className="footer">
        <div className="wrap footer-row">
          <span>
            Data by{' '}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko API
            </a>{' '}
            · Reference prices: Alpha Vantage
          </span>
          <span>Not financial advice. Small sample: about 12 weekends of history.</span>
        </div>
      </footer>
    </>
  );
}
