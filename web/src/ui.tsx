import { useEffect, useState, type ReactNode } from 'react';
import { signedPct } from './api';

export function Gap({ value, size = 'md' }: { value: number; size?: 'md' | 'lg' | 'xl' }) {
  const up = value >= 0;
  return (
    <span className={`gap gap-${size} ${up ? 'up' : 'down'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'} </span>
      <span className="sr-only">{up ? 'up ' : 'down '}</span>
      {signedPct(value)}
    </span>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <Card className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value mono">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </Card>
  );
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function duration(sec: number) {
  if (sec <= 0) return 'now';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0
    ? `${d}d ${h}h ${String(m).padStart(2, '0')}m`
    : `${h}h ${String(m).padStart(2, '0')}m`;
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="segmented">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LoadState({ state, what }: { state: 'loading' | 'error'; what: string }) {
  return state === 'loading' ? (
    <div className="skeleton" aria-live="polite">
      Loading {what}…
    </div>
  ) : (
    <div role="alert" className="card notice">
      Could not load {what}.{' '}
      <button type="button" className="link" onClick={() => location.reload()}>
        Try again
      </button>
    </div>
  );
}
