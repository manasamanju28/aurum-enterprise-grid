import { PageHeader, Panel, Kpi, StatusPill } from '../components';
import quality from '../generated/quality.json';

/* Everything on this page is read from measured results in docs/evidence/ (see scripts/gen-quality.mjs). */
type Bench = { rows: number; firstRenderMs: number; sortMs: number; filterMs: number; clearFilterMs: number; groupMs: number; scrollAvgFps: number; scrollP95FrameMs: number; liveUpdatesPerSec?: number; liveP95FrameMs?: number; heapMB: number };
const q = quality as unknown as {
  benchmark: { date: string; data: { browser: string; machine: { cpu: string; cores: number; memoryGB: number; os: string }; viewport: string; method: string; version: string; results: Bench[] } } | null;
  soak: { date: string; data: { minutes: number; updates: number; userActions: number; baseline: { heapMB: number; nodes: number }; end: { heapMB: number; nodes: number }; peakHeapMB: number; heapGrowthPct: number; samples: Array<{ t: number; heapMB: number }> } } | null;
  lifecycle: { date: string; data: { cycles: number; before: { heapMB: number; nodes: number; listeners: number }; after: { heapMB: number; nodes: number; listeners: number } } } | null;
  frameworks: { date: string; data: { results: Array<{ framework: string; label: string; versions: Record<string, string>; ok: boolean; tests: string }> } } | null;
  size: { date: string; data: Array<{ label: string; minKB: number; gzipKB: number }> } | null;
  coverage: { date: string; data: { statements: number; branches: number; functions: number; lines: number } } | null;
  mutation: { date: string; data: { overall: number; files: Array<{ file: string; what: string; score: number }> } } | null;
  tests: { date: string; data: { unit: number; e2e: number; visual: number; browsersRun: string[]; browsersInCi: string[] } } | null;
};

const fmtRows = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}k`);
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const SIZE_NAMES: Record<string, string> = { core: 'Core grid', 'core (createGrid only)': 'Core, tree-shaken (createGrid only)', enterprise: 'Enterprise features', charts: 'Charts', ai: 'AI tools', dashboard: 'Dashboards', gantt: 'Gantt', react: 'React adapter', vue: 'Vue adapter', vanilla: 'Vanilla helper' };

export default function QualityPage() {
  const b = q.benchmark?.data;
  const soak = q.soak?.data;
  const life = q.lifecycle?.data;
  return (
    <div className="stack quality-page">
      <PageHeader title="Quality and speed">
        Measured results, not promises: how fast the grid is, whether it stays stable all day, which framework versions and
        browsers it is tested on, and how thoroughly. Every number comes from a script in the repository that you can run yourself.
      </PageHeader>

      <div className="kpi-row">
        {soak && <Kpi label={`Memory after ${soak.minutes} min of live updates`} value={`${soak.heapGrowthPct >= 0 ? '+' : ''}${soak.heapGrowthPct}%`} delta={{ label: `${soak.updates.toLocaleString('en-GB')} updates`, direction: 'flat' }} />}
        {b && <Kpi label={`First render, ${fmtRows(b.results.at(-1)!.rows)} rows`} value={ms(b.results.at(-1)!.firstRenderMs)} />}
        {q.frameworks && <Kpi label="Framework versions passing" value={`${q.frameworks.data.results.filter((r) => r.ok).length} / ${q.frameworks.data.results.length}`} />}
        {q.tests && <Kpi label="Automated tests" value={(q.tests.data.unit + q.tests.data.e2e + q.tests.data.visual).toLocaleString('en-GB')} />}
      </div>

      {b && (
        <Panel id="speed" title="Speed" description={`${b.method.charAt(0).toUpperCase()}${b.method.slice(1)}. ${b.browser.replace(/^chromium/, 'Chromium')}, ${b.machine.cores}-core ${b.machine.cpu}, ${b.machine.memoryGB} GB, ${b.viewport}. Measured ${q.benchmark!.date}.`}>
          <div className="table-scroll">
            <table className="control-table num-table">
              <thead>
                <tr><th>Rows</th><th>First render</th><th>Sort</th><th>Quick filter</th><th>Group</th><th>Scrolling (avg fps)</th><th>Live updates</th></tr>
              </thead>
              <tbody>
                {b.results.map((r) => (
                  <tr key={r.rows}>
                    <td>{r.rows.toLocaleString('en-GB')}</td>
                    <td>{ms(r.firstRenderMs)}</td>
                    <td>{ms(r.sortMs)}</td>
                    <td>{ms(r.filterMs)}</td>
                    <td>{ms(r.groupMs)}</td>
                    <td>{Math.round(r.scrollAvgFps)} fps</td>
                    <td>{r.liveUpdatesPerSec ? `${r.liveUpdatesPerSec.toLocaleString('en-GB')}/s, frames ≤ ${Math.round(r.liveP95FrameMs!)} ms (p95)` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">Times end when the browser has painted the result, not when the call returns. Headless browser without a GPU, so real desktops scroll more smoothly. Run it yourself: <code>BENCH=1 npx playwright test e2e/benchmark.spec.ts --project=desktop</code></p>
        </Panel>
      )}

      <div className="cols-2">
        {soak && (
          <Panel id="soak" title="All-day stability" description={`A trading-desk day compressed into ${soak.minutes} minutes: 10,000 rows, 1,000 price changes a second, while sorting, filtering, grouping and scrolling (${soak.userActions.toLocaleString('en-GB')} user actions).`}>
            <ul className="check-list">
              <li>Memory after garbage collection: {soak.baseline.heapMB} MB at the start, {soak.end.heapMB} MB at the end (peak {soak.peakHeapMB} MB).</li>
              <li>Page elements: {soak.baseline.nodes.toLocaleString('en-GB')} at the start, {soak.end.nodes.toLocaleString('en-GB')} at the end.</li>
              {life && <li>{life.cycles} grids created and destroyed: memory {life.before.heapMB} → {life.after.heapMB} MB, page elements {life.before.nodes} → {life.after.nodes}, event listeners {life.before.listeners} → {life.after.listeners}.</li>}
            </ul>
            <p className="hint">Measured {q.soak!.date}. A 30-minute run repeats weekly in CI.</p>
          </Panel>
        )}
        {q.frameworks && (
          <Panel id="frameworks" title="Framework versions" description="The React, Vue and Angular adapter tests, run against each version.">
            <div className="table-scroll">
              <table className="control-table">
                <thead><tr><th>Version</th><th>Installed</th><th>Result</th></tr></thead>
                <tbody>
                  {q.frameworks.data.results.map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td><code>{Object.values(r.versions)[0]}</code></td>
                      <td>{r.ok ? <StatusPill tone="ok">{r.tests}</StatusPill> : <StatusPill tone="error">failed</StatusPill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">Measured {q.frameworks.date}. Re-run weekly in CI: <code>node scripts/framework-matrix.mjs</code></p>
          </Panel>
        )}
      </div>

      <div className="cols-2">
        {q.tests && (
          <Panel id="testing" title="How it is tested" description="Every change runs these before it can be released.">
            <ul className="check-list">
              <li>{q.tests.data.unit.toLocaleString('en-GB')} unit tests, including fuzz and security tests.</li>
              <li>{q.tests.data.e2e} end-to-end tests in a real browser, including strict Content-Security-Policy, injection attempts and accessibility checks with axe.</li>
              <li>{q.tests.data.visual} screenshot tests across light, dark and high-contrast themes.</li>
              {q.coverage && <li>Code coverage: {q.coverage.data.lines}% of lines and {q.coverage.data.branches}% of branches. The build fails if it drops.</li>}
              <li>Browsers run so far: {q.tests.data.browsersRun.join(', ')}. Set up to run on every change: {q.tests.data.browsersInCi.join(', ')}.</li>
            </ul>
          </Panel>
        )}
        {q.mutation && (
          <Panel id="mutation" title="Do the tests catch mistakes?" description="Mutation testing deliberately breaks the code in thousands of small ways and checks that a test fails each time. Higher is better.">
            <div className="table-scroll">
              <table className="control-table">
                <thead><tr><th>Module</th><th>Mistakes caught</th></tr></thead>
                <tbody>
                  {q.mutation.data.files.map((f) => <tr key={f.file}><td>{f.what}</td><td>{f.score}%</td></tr>)}
                </tbody>
              </table>
            </div>
            <p className="hint">Measured {q.mutation.date} with Stryker: <code>pnpm mutation</code></p>
          </Panel>
        )}
      </div>

      <div className="cols-2">
        {q.size && (
          <Panel id="size" title="Download size" description="Minified and gzipped. Install only the packages you use.">
            <div className="table-scroll">
              <table className="control-table num-table">
                <thead><tr><th>Package</th><th>gzip</th></tr></thead>
                <tbody>{q.size.data.map((s) => <tr key={s.label}><td>{SIZE_NAMES[s.label] ?? s.label}</td><td>{s.gzipKB} KB</td></tr>)}</tbody>
              </table>
            </div>
            <p className="hint">Measured {q.size.date}. CI fails a change that goes over the size budget: <code>pnpm size</code></p>
          </Panel>
        )}
        <Panel id="supply-chain" title="Supply chain" description="What you can check before you install.">
          <ul className="check-list">
            <li>No runtime dependencies outside Aurum Grid's own packages.</li>
            <li>A CycloneDX software bill of materials (SBOM) is produced for each release.</li>
            <li>Packages are published with npm provenance, linking each version to the build that made it.</li>
            <li>Every CI action is pinned to an exact commit, and the OpenSSF Scorecard checks the repository weekly.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
