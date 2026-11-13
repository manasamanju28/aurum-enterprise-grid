/*
 * A stand-in for a database: N synthetic customer records held column by column in typed arrays
 * (about 20 bytes a record), answering the grid's server-side requests the way a SQL backend would:
 * WHERE (filters) → GROUP BY (rowGroupCols at the current depth) → ORDER BY → LIMIT/OFFSET.
 * All names and numbers are generated. No real people or institutions.
 */
import { evaluateColumnFilter, isFilterModelActive, type FilterModel, type IServerSideDatasource, type IServerSideGetRowsRequest, type SortModelItem } from '@aurum-grid/core';

export interface CaseRecord {
  recordId: string;
  customer: string;
  region: string;
  country: string;
  segment: string;
  priority: string;
  status: string;
  owner: string;
  channel: string;
  value: number;
  openedDaysAgo: number;
  slaDaysLeft: number;
}

export const REGIONS = ['EMEA', 'Americas', 'APAC'];
const COUNTRIES: Record<string, string[]> = { EMEA: ['GB', 'DE', 'FR', 'NL', 'AE', 'ZA'], Americas: ['US', 'CA', 'BR', 'MX'], APAC: ['SG', 'HK', 'JP', 'AU', 'IN'] };
const ALL_COUNTRIES = REGIONS.flatMap((r) => COUNTRIES[r]);
export const PRIORITIES = ['High', 'Medium', 'Low'];
export const STATUSES = ['New', 'In progress', 'Waiting on customer', 'Escalated', 'Closed'];
const SEGMENTS = ['Consumer', 'Small business', 'Mid-market', 'Enterprise'];
const OWNERS = ['A. Okafor', 'B. Lindqvist', 'C. Moreau', 'D. Tanaka', 'E. Rossi', 'F. Haddad', 'G. Novak', 'H. Silva', 'I. Kowalski', 'J. Mensah', 'K. Iyer', 'L. Brennan'];
const FIRST = ['Ada', 'Alan', 'Grace', 'Linus', 'Katherine', 'Tim', 'Margaret', 'Dennis', 'Barbara', 'Ken', 'Radia', 'Edsger', 'Frances', 'John', 'Hedy', 'Claude'];
const LAST = ['Lovelace', 'Turing', 'Hopper', 'Torvalds', 'Johnson', 'Berners-Lee', 'Hamilton', 'Ritchie', 'Liskov', 'Thompson', 'Perlman', 'Dijkstra', 'Allen', 'Backus', 'Lamarr', 'Shannon'];
const SLA_BY_PRIORITY = [10, 30, 60];
const CHANNELS = ['Web', 'Email', 'Phone', 'Partner'];

type Dict = { values: string[]; codes: Uint8Array };

export interface ServerStats {
  requests: number;
  rowsSent: number;
  lastMs: number;
  last: IServerSideGetRowsRequest | null;
}

export interface RecordsServer {
  size: number;
  buildMs: number;
  datasource: IServerSideDatasource<CaseRecord>;
  stats: ServerStats;
  /** Answer a request synchronously (used by the benchmark). */
  query(req: IServerSideGetRowsRequest): { rowData: CaseRecord[]; rowCount: number; ms: number };
  /** Where the value sits: Segment → Priority → Status totals, for the flow chart. */
  flows(measure: 'value' | 'records'): Array<{ from: string; to: string; value: number }>;
  setLatency(ms: number): void;
  onChange(cb: () => void): () => void;
}

export function createRecordsServer(size: number, seed = 20261112): RecordsServer {
  const t0 = performance.now();
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const region = new Uint8Array(size);
  const country = new Uint8Array(size);
  const segment = new Uint8Array(size);
  const priority = new Uint8Array(size);
  const status = new Uint8Array(size);
  const owner = new Uint8Array(size);
  const channel = new Uint8Array(size);
  const value = new Float64Array(size);
  const opened = new Uint16Array(size);
  for (let i = 0; i < size; i++) {
    const r = rand();
    const reg = r < 0.46 ? 0 : r < 0.78 ? 1 : 2;
    region[i] = reg;
    const cs = COUNTRIES[REGIONS[reg]];
    country[i] = ALL_COUNTRIES.indexOf(cs[Math.floor(rand() * cs.length)]);
    const seg = rand();
    segment[i] = seg < 0.55 ? 0 : seg < 0.82 ? 1 : seg < 0.95 ? 2 : 3;
    const ch = rand();
    channel[i] = ch < 0.45 ? 0 : ch < 0.75 ? 1 : ch < 0.93 ? 2 : 3;
    const pr = rand() + (segment[i] === 3 ? 0.2 : 0);
    priority[i] = pr > 0.88 ? 0 : pr > 0.55 ? 1 : 2;
    const st = rand();
    status[i] = st < 0.18 ? 0 : st < 0.46 ? 1 : st < 0.62 ? 2 : st < 0.67 + (priority[i] === 0 ? 0.08 : 0) ? 3 : 4;
    owner[i] = Math.floor(rand() * OWNERS.length);
    const scale = [2_000, 40_000, 900_000, 3_500_000][segment[i]];
    value[i] = Math.round(scale * (0.2 + rand() * 1.6));
    opened[i] = Math.floor(rand() * 120);
  }
  const dicts: Record<string, Dict> = {
    region: { values: REGIONS, codes: region },
    country: { values: ALL_COUNTRIES, codes: country },
    segment: { values: SEGMENTS, codes: segment },
    priority: { values: PRIORITIES, codes: priority },
    status: { values: STATUSES, codes: status },
    owner: { values: OWNERS, codes: owner },
    channel: { values: CHANNELS, codes: channel },
  };
  const slaLeft = (i: number) => SLA_BY_PRIORITY[priority[i]] - opened[i];
  const cell = (i: number, col: string): string | number => {
    const d = dicts[col];
    if (d) return d.values[d.codes[i]];
    switch (col) {
      case 'recordId': return `C-${String(i + 1).padStart(7, '0')}`;
      case 'customer': return `${FIRST[(i * 7) % FIRST.length]} ${LAST[(i * 13 + (i >> 4)) % LAST.length]}`;
      case 'value': return value[i];
      case 'openedDaysAgo': return opened[i];
      case 'slaDaysLeft': return slaLeft(i);
      default: return '';
    }
  };
  const row = (i: number): CaseRecord => ({
    recordId: cell(i, 'recordId') as string,
    customer: cell(i, 'customer') as string,
    region: REGIONS[region[i]],
    country: ALL_COUNTRIES[country[i]],
    segment: SEGMENTS[segment[i]],
    priority: PRIORITIES[priority[i]],
    status: STATUSES[status[i]],
    owner: OWNERS[owner[i]],
    channel: CHANNELS[channel[i]],
    value: value[i],
    openedDaysAgo: opened[i],
    slaDaysLeft: slaLeft(i),
  });
  const buildMs = performance.now() - t0;

  // ---- WHERE ----
  let filterKey = '\u0000';
  let matched: Int32Array = new Int32Array(0);
  const where = (fm: FilterModel): Int32Array => {
    const key = JSON.stringify(fm ?? {});
    if (key === filterKey) return matched;
    const active = Object.entries(fm ?? {}).filter(([, m]) => isFilterModelActive(m));
    const out = new Int32Array(size);
    let n = 0;
    for (let i = 0; i < size; i++) {
      let ok = true;
      for (const [col, m] of active) {
        if (!evaluateColumnFilter(m, cell(i, col))) { ok = false; break; }
      }
      if (ok) out[n++] = i;
    }
    matched = out.subarray(0, n);
    filterKey = key;
    cache.clear();
    return matched;
  };

  // ---- ORDER BY ----
  const orderBy = (idx: Int32Array, sort: SortModelItem[]): Int32Array => {
    if (!sort.length) return idx;
    const out = Int32Array.from(idx);
    const cmps = sort.map((m) => {
      const dir = m.sort === 'desc' ? -1 : 1;
      const d = dicts[m.colId];
      if (d) {
        // compare dictionary codes by their label order
        const rank = new Uint8Array(d.values.length);
        [...d.values].map((v, k) => [v, k] as const).sort((a, b) => a[0].localeCompare(b[0])).forEach(([, k], r) => (rank[k] = r));
        return (a: number, b: number) => dir * (rank[d.codes[a]] - rank[d.codes[b]]);
      }
      if (m.colId === 'value') return (a: number, b: number) => dir * (value[a] - value[b]);
      if (m.colId === 'openedDaysAgo') return (a: number, b: number) => dir * (opened[a] - opened[b]);
      if (m.colId === 'slaDaysLeft') return (a: number, b: number) => dir * (slaLeft(a) - slaLeft(b));
      return (a: number, b: number) => dir * String(cell(a, m.colId)).localeCompare(String(cell(b, m.colId)));
    });
    out.sort((a, b) => {
      for (const c of cmps) {
        const r = c(a, b);
        if (r) return r;
      }
      return a - b;
    });
    return out;
  };

  const cache = new Map<string, { groups?: Record<string, unknown>[]; leaves?: Int32Array }>();

  const query = (req: IServerSideGetRowsRequest) => {
    const t = performance.now();
    const base = where(req.filterModel);
    const depth = req.groupKeys.length;
    const key = JSON.stringify([req.groupKeys, req.rowGroupCols.map((c) => c.id), depth < req.rowGroupCols.length ? req.sortModel.filter((m) => m.colId === req.rowGroupCols[depth].id || m.colId === 'value') : req.sortModel]);
    let entry = cache.get(key);
    if (!entry) {
      // rows inside the opened group
      const scopeCols = req.groupKeys.map((k, d) => {
        const dict = dicts[req.rowGroupCols[d].id];
        return { dict, code: dict ? dict.values.indexOf(k) : -1, id: req.rowGroupCols[d].id, k };
      });
      let scope = base;
      if (scopeCols.length) {
        const out = new Int32Array(base.length);
        let n = 0;
        for (let j = 0; j < base.length; j++) {
          const i = base[j];
          if (scopeCols.every((c) => (c.dict ? c.dict.codes[i] === c.code : String(cell(i, c.id)) === c.k))) out[n++] = i;
        }
        scope = out.subarray(0, n);
      }
      if (depth < req.rowGroupCols.length) {
        const col = req.rowGroupCols[depth].id;
        const buckets = new Map<string, { n: number; sum: number }>();
        for (let j = 0; j < scope.length; j++) {
          const i = scope[j];
          const v = String(cell(i, col));
          let b = buckets.get(v);
          if (!b) buckets.set(v, (b = { n: 0, sum: 0 }));
          b.n++;
          b.sum += value[i];
        }
        let groups = [...buckets.entries()].map(([k, b]) => ({ [col]: k, childCount: b.n, value: b.sum }) as Record<string, unknown>);
        const sort = req.sortModel.find((m) => m.colId === col || m.colId === 'value');
        groups.sort((a, b) => String(a[col]).localeCompare(String(b[col])));
        if (sort) {
          const dir = sort.sort === 'desc' ? -1 : 1;
          groups = sort.colId === 'value'
            ? groups.sort((a, b) => dir * ((a.value as number) - (b.value as number)))
            : groups.sort((a, b) => dir * String(a[col]).localeCompare(String(b[col])));
        }
        entry = { groups };
      } else {
        entry = { leaves: orderBy(scope, req.sortModel) };
      }
      cache.set(key, entry);
    }
    let rowData: CaseRecord[];
    let rowCount: number;
    if (entry.groups) {
      rowData = entry.groups.slice(req.startRow, req.endRow) as unknown as CaseRecord[];
      rowCount = entry.groups.length;
    } else {
      const leaves = entry.leaves!;
      const end = Math.min(req.endRow, leaves.length);
      rowData = [];
      for (let j = req.startRow; j < end; j++) rowData.push(row(leaves[j]));
      rowCount = leaves.length;
    }
    return { rowData, rowCount, ms: performance.now() - t };
  };

  let latency = 150;
  const listeners = new Set<() => void>();
  const stats: ServerStats = { requests: 0, rowsSent: 0, lastMs: 0, last: null };
  const datasource: IServerSideDatasource<CaseRecord> = {
    getRows(params) {
      setTimeout(() => {
        try {
          const res = query(params.request);
          stats.requests++;
          stats.rowsSent += res.rowData.length;
          stats.lastMs = res.ms;
          stats.last = params.request;
          params.success({ rowData: res.rowData, rowCount: res.rowCount });
          listeners.forEach((l) => l());
        } catch {
          params.fail();
        }
      }, latency);
    },
  };
  const flows = (measure: 'value' | 'records') => {
    const a = new Float64Array(SEGMENTS.length * PRIORITIES.length);
    const b = new Float64Array(PRIORITIES.length * STATUSES.length);
    for (let i = 0; i < size; i++) {
      const v = measure === 'records' ? 1 : value[i];
      a[segment[i] * PRIORITIES.length + priority[i]] += v;
      b[priority[i] * STATUSES.length + status[i]] += v;
    }
    const out: Array<{ from: string; to: string; value: number }> = [];
    SEGMENTS.forEach((sg, x) => PRIORITIES.forEach((pr, y) => out.push({ from: sg, to: `${pr} priority`, value: a[x * PRIORITIES.length + y] })));
    PRIORITIES.forEach((pr, x) => STATUSES.forEach((st, y) => out.push({ from: `${pr} priority`, to: st, value: b[x * STATUSES.length + y] })));
    return out;
  };
  return {
    size,
    buildMs,
    flows,
    datasource,
    stats,
    query,
    setLatency: (ms) => { latency = ms; },
    onChange: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
  };
}
