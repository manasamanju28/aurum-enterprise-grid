// Sample data for the examples. Deterministic, so every run looks the same.
export function rng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length)];
export const DESKS = ['FX', 'Rates', 'Credit', 'Equities', 'Commodities'];
export const REGIONS = ['EMEA', 'Americas', 'APAC'];
const TRADERS = ['D. Rossi', 'A. Schmidt', 'B. Okafor', 'G. Chen', 'I. Kowalski', 'J. Dubois'];
const INSTRUMENTS = ['EURUSD Fwd', 'UST 10Y', 'Bund 5Y', 'iTraxx Main', 'SPX Option', 'Brent Swap', 'GBPUSD Spot', 'Gilt 30Y'];
const STATUSES = ['Booked', 'Pending', 'Confirmed', 'Settled', 'Cancelled'];

export function makeTrades(n = 500, seed = 7) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const quantity = Math.round(1000 + r() * 99000);
    const price = Math.round((20 + r() * 180) * 100) / 100;
    return {
      tradeId: `T-${String(100000 + i)}`,
      trader: pick(r, TRADERS),
      desk: pick(r, DESKS),
      region: pick(r, REGIONS),
      instrument: pick(r, INSTRUMENTS),
      currency: pick(r, ['GBP', 'USD', 'EUR', 'JPY']),
      side: r() > 0.5 ? 'Buy' : 'Sell',
      quantity,
      price,
      pnl: Math.round((r() - 0.45) * quantity * 0.6),
      status: pick(r, STATUSES),
      tradeDate: `2026-${String(1 + Math.floor(r() * 9)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`,
    };
  });
}
