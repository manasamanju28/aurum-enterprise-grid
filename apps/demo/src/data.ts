/* Deterministic sample data so screenshots and tests are reproducible. */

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
const pick = <T,>(r: () => number, arr: readonly T[]) => arr[Math.floor(r() * arr.length)];

export const DESKS = ['FX', 'Rates', 'Credit', 'Equities', 'Commodities'] as const;
export const REGIONS = ['EMEA', 'Americas', 'APAC'] as const;
export const TRADERS = ['D. Rossi', 'A. Schmidt', 'B. Okafor', 'G. Chen', 'I. Kowalski', 'J. Dubois', 'F. Silva', 'C. Tanaka', 'M. Haddad', 'P. Nair'] as const;
const INSTRUMENTS: Record<string, string[]> = {
  FX: ['EURUSD', 'GBPUSD', 'USDJPY', 'EURGBP', 'AUDUSD'],
  Rates: ['UST 2Y', 'UST 10Y', 'Gilt 30Y', 'SOFR Swap', 'Bund 10Y'],
  Credit: ['CDX IG', 'iTraxx Main', 'CDX HY', 'iTraxx XO'],
  Equities: ['DAX Future', 'SPX Future', 'FTSE Future', 'Nikkei Future'],
  Commodities: ['Gold', 'Brent', 'WTI', 'Copper', 'Silver'],
};
export const CCYS = ['GBP', 'USD', 'EUR', 'JPY'] as const;
export const STATUSES = ['Booked', 'Pending', 'Confirmed', 'Settled', 'Cancelled'] as const;

export interface Trade {
  tradeId: string;
  trader: string;
  desk: string;
  region: string;
  instrument: string;
  currency: string;
  side: 'Buy' | 'Sell';
  quantity: number;
  price: number;
  pnl: number;
  status: string;
  tradeDate: string;
  counterparty: string;
  /** Standard settlement instructions (edited with a popup form in the demo). */
  settlement?: Settlement;
}

export interface Settlement { account: string; bic: string; reference: string }

const CPTYS = ['Barclays', 'HSBC', 'JPMorgan', 'BNP Paribas', 'Nomura', 'UBS', 'Citi', 'Société Générale'];

export function makeTrade(r: () => number, i: number): Trade {
  const desk = pick(r, DESKS);
  const day = 1 + Math.floor(r() * 270);
  const d = new Date(Date.UTC(2026, 0, 1) + day * 86_400_000);
  const price = Math.round((40 + r() * 160) * 100) / 100;
  return {
    tradeId: `T${String(100000 + i)}`,
    trader: pick(r, TRADERS),
    desk,
    region: pick(r, REGIONS),
    instrument: pick(r, INSTRUMENTS[desk]),
    currency: pick(r, CCYS),
    side: r() > 0.5 ? 'Buy' : 'Sell',
    quantity: Math.round(1 + r() * 99) * 1000,
    price,
    pnl: Math.round((r() - 0.42) * 180_000),
    status: r() > 0.12 ? pick(r, STATUSES.slice(0, 4)) : 'Cancelled',
    tradeDate: d.toISOString().slice(0, 10),
    counterparty: pick(r, CPTYS),
  };
}

export { CPTYS };

/** Demo-only settlement instructions: BICs use a fictitious 'D' bank prefix (ISO 9362 shape, not real banks). */
export function settlementFor(t: Trade): Settlement {
  const letters = t.counterparty.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().padEnd(3, 'X').slice(0, 3);
  const ctry = t.region === 'EMEA' ? 'GB' : t.region === 'APAC' ? 'SG' : 'US';
  return { account: `NOSTRO-${t.currency}-${t.tradeId.slice(-4)}`, bic: `D${letters}${ctry}2L`, reference: t.tradeId };
}

export function makeTrades(n: number, seed = 7): Trade[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => makeTrade(r, i));
}

/* ---------------- people / org ---------------- */

export interface Person {
  id: string;
  name: string;
  title: string;
  department: string;
  location: string;
  managerId: string | null;
  manager: string;
  status: 'Active' | 'On leave' | 'Contractor';
  salary: number;
  tenure: number;
  remote: boolean;
  rating: number;
  path: string[];
}

const FIRST = ['Ava', 'Noah', 'Mia', 'Leo', 'Zara', 'Omar', 'Ivy', 'Ravi', 'Lena', 'Kai', 'Nia', 'Theo', 'Sara', 'Arjun', 'Elif', 'Hugo', 'Maya', 'Yusuf', 'Chloe', 'Dev'];
const LAST = ['Shetty', 'Patel', 'Novak', 'Okoro', 'Lindqvist', 'Moreau', 'Kim', 'Rahman', 'Costa', 'Weber', 'Ito', 'Byrne', 'Mendes', 'Hale', 'Varga'];
const LOCATIONS = ['London', 'New York', 'Singapore', 'Frankfurt', 'Bangalore'];

export function makePeople(seed = 11): Person[] {
  const r = rng(seed);
  const name = () => `${pick(r, FIRST)} ${pick(r, LAST)}`;
  const people: Person[] = [];
  let n = 0;
  const add = (title: string, department: string, manager: Person | null, base: number): Person => {
    const p: Person = {
      id: `E${String(++n).padStart(3, '0')}`, name: name(), title, department, location: pick(r, LOCATIONS),
      managerId: manager?.id ?? null, manager: manager?.name ?? '—',
      status: (() => { const x = r(); return x > 0.92 ? 'On leave' : x > 0.82 ? 'Contractor' : 'Active'; })(), salary: Math.round((base * (0.85 + r() * 0.4)) / 1000) * 1000,
      tenure: Math.round(r() * 14 * 10) / 10, remote: r() > 0.62, rating: 1 + Math.floor(r() * 5), path: [],
    };
    p.path = manager ? [...manager.path, p.id] : [p.id];
    people.push(p);
    return p;
  };
  const ceo = add('Chief Executive Officer', 'Executive', null, 420_000);
  const depts: Array<[string, string, number]> = [['Engineering', 'CTO', 6], ['Trading', 'Head of Trading', 5], ['Risk', 'Chief Risk Officer', 4], ['Operations', 'COO', 4], ['Sales', 'Head of Sales', 4]];
  for (const [dept, title, teams] of depts) {
    const head = add(title, dept, ceo, 260_000);
    for (let t = 0; t < teams; t++) {
      const lead = add(`${dept} Lead`, dept, head, 165_000);
      const size = 3 + Math.floor(r() * 6);
      for (let k = 0; k < size; k++) add(pick(r, dept === 'Engineering' ? ['Software Engineer', 'Senior Engineer', 'SRE', 'Data Engineer'] : dept === 'Trading' ? ['Trader', 'Quant', 'Associate'] : ['Analyst', 'Associate', 'Specialist']), dept, lead, 95_000);
    }
  }
  return people;
}

/* ---------------- project tasks ---------------- */

import type { GanttTask } from '@aurum-grid/gantt';

export function makeProject(): GanttTask[] {
  return [
    { id: 'P1', name: 'Aurum Grid 1.0 launch', start: '2026-10-01', end: '2026-10-01', progress: 0 },
    { id: 'D', name: 'Design', start: '2026-10-01', end: '2026-10-01', progress: 0, parent: 'P1' },
    { id: 'D1', name: 'Brand & theme tokens', start: '2026-10-01', end: '2026-10-07', progress: 100, parent: 'D', assignee: 'Maya' },
    { id: 'D2', name: 'Interaction specs', start: '2026-10-05', end: '2026-10-14', progress: 80, parent: 'D', assignee: 'Leo', dependencies: ['D1'] },
    { id: 'B', name: 'Build', start: '2026-10-01', end: '2026-10-01', progress: 0, parent: 'P1' },
    { id: 'B1', name: 'Core engine', start: '2026-10-08', end: '2026-10-28', progress: 70, parent: 'B', assignee: 'Ravi', dependencies: ['D1'] },
    { id: 'B2', name: 'Enterprise modules', start: '2026-10-20', end: '2026-11-10', progress: 35, parent: 'B', assignee: 'Zara', dependencies: ['B1'] },
    { id: 'B3', name: 'React & Vue adapters', start: '2026-10-29', end: '2026-11-06', progress: 50, parent: 'B', assignee: 'Kai', dependencies: ['B1'] },
    { id: 'B4', name: 'Licensing & trial', start: '2026-11-02', end: '2026-11-09', progress: 20, parent: 'B', assignee: 'Omar', dependencies: ['B1'] },
    { id: 'Q', name: 'Quality', start: '2026-10-01', end: '2026-10-01', progress: 0, parent: 'P1' },
    { id: 'Q1', name: 'Accessibility audit', start: '2026-11-11', end: '2026-11-17', progress: 0, parent: 'Q', assignee: 'Elif', dependencies: ['B2', 'B3'] },
    { id: 'Q2', name: 'Performance benchmarks', start: '2026-11-11', end: '2026-11-14', progress: 0, parent: 'Q', assignee: 'Ravi', dependencies: ['B2'] },
    { id: 'L', name: 'Release', start: '2026-10-01', end: '2026-10-01', progress: 0, parent: 'P1' },
    { id: 'L1', name: 'Docs & examples', start: '2026-11-04', end: '2026-11-18', progress: 15, parent: 'L', assignee: 'Lena', dependencies: ['B3'] },
    { id: 'L2', name: 'Publish to npm', start: '2026-11-19', end: '2026-11-19', progress: 0, parent: 'L', milestone: true, dependencies: ['Q1', 'Q2', 'L1', 'B4'] },
  ];
}


/* ---------------- price history (deterministic, generated on demand) ---------------- */

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 16 recent prices ending at the trade's current price. Cheap enough to compute per visible cell. */
export function priceHistory(t: Pick<Trade, 'tradeId' | 'price'> & { history?: number[] }): number[] {
  if (t.history) return t.history;
  const r = rng(hash(t.tradeId));
  const out = [t.price];
  for (let i = 0; i < 15; i++) out.unshift(Math.max(1, out[0] * (1 + (r() - 0.5) * 0.035)));
  return out.map((v) => Math.round(v * 100) / 100);
}

/* ---------------- deliberately messy order data ---------------- */

export interface Order {
  order: string;
  customer: string;
  region: string;
  product: string;
  quantity: string | number;
  price: string | number;
  trader: string;
}

export function makeMessyOrders(): Order[] {
  const r = rng(99);
  const customers: Array<[string[], string]> = [
    [['Acme Corp', 'acme corp', 'Acme Corp ', 'ACME Corp'], 'APAC'],
    [['Stark Industries', 'Stark  Industries', 'stark industries'], 'EMEA'],
    [['Globex', 'Globex', 'Glbex'], 'Americas'],
    [['Wayne Enterprises', 'Wayne Enterprises'], 'Americas'],
    [['Initech', ' Initech'], 'EMEA'],
    [['Umbrella Group', 'Umbrella group'], 'APAC'],
  ];
  const products = ['FX Forwards', 'Swaps', 'Bonds', 'Options', 'Swaps ', 'fx forwards'];
  const traders = ['D. Rossi', 'B. Okafor', 'G. Chen', 'J. Dubois'];
  const regionSpelling: Record<string, string[]> = { APAC: ['APAC', 'APAC', 'apac'], EMEA: ['EMEA', 'EMEA', 'emea'], Americas: ['Americas', 'Americas', 'americas '] };
  const rows: Order[] = [];
  for (let i = 0; i < 46; i++) {
    const [names, region] = customers[Math.floor(r() * customers.length)];
    const qty = Math.round(1 + r() * 60) * 50;
    const price = Math.round((90 + r() * 30) * 100) / 100;
    const asText = r() < 0.22;
    rows.push({
      order: `O-${String(i + 1).padStart(4, '0')}`,
      customer: names[Math.floor(r() * names.length)],
      region: r() < 0.08 ? '' : regionSpelling[region][Math.floor(r() * 3)],
      product: products[Math.floor(r() * products.length)],
      quantity: asText ? qty.toLocaleString('en-GB') : qty,
      price: r() < 0.15 ? ` ${price} ` : price,
      trader: traders[Math.floor(r() * traders.length)],
    });
  }
  // exact duplicates (double-booked)
  rows.splice(9, 0, { ...rows[8] });
  rows.splice(21, 0, { ...rows[20] });
  rows.push({ ...rows[33] });
  return rows;
}

/* ---------------- monthly figures for smart-chart examples ---------------- */

export function monthlyPnl(trades: Trade[]): Array<{ month: string; pnl: number; trades: number }> {
  const m = new Map<string, { pnl: number; trades: number }>();
  for (const t of trades) {
    const k = t.tradeDate.slice(0, 7);
    const e = m.get(k) ?? { pnl: 0, trades: 0 };
    e.pnl += t.pnl;
    e.trades++;
    m.set(k, e);
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, e]) => ({ month, ...e }));
}
