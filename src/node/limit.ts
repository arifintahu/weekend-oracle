// Sliding-window limits for routes that spend CoinGecko calls on behalf of visitors.
export function limiter(opts: { perIpPerMinute: number; globalPerHour: number }) {
  const perIp = new Map<string, number[]>();
  let global: number[] = [];
  return (ip: string, now = Date.now()): boolean => {
    global = global.filter((t) => now - t < 3_600_000);
    const mine = (perIp.get(ip) ?? []).filter((t) => now - t < 60_000);
    if (mine.length >= opts.perIpPerMinute || global.length >= opts.globalPerHour) {
      perIp.set(ip, mine);
      return false;
    }
    mine.push(now);
    perIp.set(ip, mine);
    global.push(now);
    if (perIp.size > 10_000) perIp.clear(); // bound memory under abuse
    return true;
  };
}

// Small TTL cache keyed by string, bounded in size.
export function ttlCache<T>(ttlMs: number, max = 500) {
  const m = new Map<string, { at: number; v: T }>();
  return {
    get(k: string, now = Date.now()): T | undefined {
      const e = m.get(k);
      if (!e) return undefined;
      if (now - e.at > ttlMs) {
        m.delete(k);
        return undefined;
      }
      return e.v;
    },
    set(k: string, v: T, now = Date.now()) {
      if (m.size >= max) m.delete(m.keys().next().value!);
      m.set(k, { at: now, v });
    },
  };
}
