import quality from './generated/quality.json';

/**
 * A strip of measured results with a link to the full method. Numbers are read from docs/evidence via
 * generated/quality.json, so the strip can never claim more than the last measured run.
 */
type Q = {
  benchmark: { data: { results: Array<{ rows: number; liveUpdatesPerSec?: number; liveP95FrameMs?: number; scrollAvgFps: number }> } } | null;
  soak: { data: { minutes: number; updates: number; heapGrowthPct: number } } | null;
  frameworks: { data: { results: Array<{ ok: boolean }> } } | null;
  tests: { data: { unit: number; e2e: number; visual: number } } | null;
};
const q = quality as unknown as Q;

export function proofItems(): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  const big = q.benchmark?.data.results.find((r) => r.rows >= 1_000_000);
  if (big?.liveUpdatesPerSec) out.push({ value: `${Math.round(big.liveUpdatesPerSec / 10) * 10}/s`, label: 'live updates on 1,000,000 rows' });
  if (big) out.push({ value: `${Math.round(big.scrollAvgFps)} fps`, label: 'scrolling a million rows' });
  if (q.soak) out.push({ value: `${q.soak.data.heapGrowthPct >= 0 ? '+' : ''}${q.soak.data.heapGrowthPct}%`, label: `memory after ${q.soak.data.minutes} min of non-stop updates` });
  if (q.tests) out.push({ value: (q.tests.data.unit + q.tests.data.e2e + q.tests.data.visual).toLocaleString('en-GB'), label: 'automated tests' });
  if (q.frameworks) out.push({ value: `${q.frameworks.data.results.filter((r) => r.ok).length}/${q.frameworks.data.results.length}`, label: 'React, Vue and Angular versions passing' });
  return out;
}

export function ProofStrip({ max = 4 }: { max?: number }) {
  const items = proofItems().slice(0, max);
  if (!items.length) return null;
  return (
    <section className="proof-strip" aria-label="Measured results">
      <ul>
        {items.map((i) => (
          <li key={i.label}><strong>{i.value}</strong><span>{i.label}</span></li>
        ))}
      </ul>
      <a className="proof-link" href="#/quality">How we measured this →</a>
    </section>
  );
}
