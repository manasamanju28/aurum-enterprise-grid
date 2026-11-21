/**
 * Reproducible performance benchmark. Times what users feel: first render, sort, filter, group, scrolling
 * smoothness and live updates, at 10k, 100k and 1M rows, in a real browser. Each step is run several
 * times and the median is reported; times stop when the browser has painted the result (two animation
 * frames after the call), not when the function returns.
 *
 *   pnpm build && BENCH=1 npx playwright test e2e/benchmark.spec.ts --project=desktop
 *
 * Results: reports/benchmark.json (with the machine, browser and versions used). Run on an idle machine.
 */
import { test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';

const UMD = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.umd.js');
const CSS = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.css');
const SIZES = (process.env.BENCH_SIZES ?? '10000,100000,1000000').split(',').map(Number);
const RUNS = Number(process.env.BENCH_RUNS ?? 5);

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return +(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(1);
};

async function open(page: Page) {
  // a fresh document and JavaScript realm for every run, so nothing from the previous run stays in memory
  await page.goto('about:blank');
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div id="g" style="height:720px;width:1280px"></div></body></html>');
  await page.addStyleTag({ path: CSS });
  await page.addScriptTag({ path: UMD });
  await page.evaluate(() => {
    const w = window as any;
    w.AurumGrid.registerEnterprise?.();
    w.paint = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    w.makeRows = (n: number) => {
      const desks = ['Rates', 'FX', 'Credit', 'Equities', 'Commodities'];
      const ccy = ['GBP', 'USD', 'EUR', 'JPY', 'CHF', 'INR'];
      const out = new Array(n);
      let seed = 42;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < n; i++) {
        out[i] = { id: i, trade: `T${i}`, desk: desks[i % 5], book: `B${i % 200}`, ccy: ccy[i % 6], trader: `trader${i % 300}`, qty: Math.floor(rnd() * 10000), price: +(rnd() * 500).toFixed(2), pnl: +((rnd() - 0.5) * 1e5).toFixed(2), date: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}` };
      }
      return out;
    };
    w.columnDefs = [
      { field: 'trade' }, { field: 'desk', enableRowGroup: true }, { field: 'book' }, { field: 'ccy' }, { field: 'trader' },
      { field: 'qty', type: 'numericColumn', aggFunc: 'sum' }, { field: 'price', type: 'numericColumn' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }, { field: 'date' },
    ];
  });
}

interface Result { rows: number; firstRenderMs: number; sortMs: number; filterMs: number; clearFilterMs: number; groupMs: number; scrollAvgFps: number; scrollP95FrameMs: number; liveUpdatesPerSec?: number; liveP95FrameMs?: number; heapMB: number; dataMB: number }

test.describe('benchmark', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only, so numbers are comparable run to run');
  test.skip(!process.env.BENCH, 'set BENCH=1 to run the benchmark');

  test('first render, sort, filter, group, scroll and live updates', async ({ page, browser }) => {
    test.setTimeout(30 * 60_000);
    const results: Result[] = [];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');

    for (const n of SIZES) {
      const runs: Record<string, number[]> = {};
      const add = (k: string, v: number) => (runs[k] ??= []).push(v);
      const runsHere = n >= 1_000_000 ? Math.min(RUNS, 3) : RUNS;
      for (let r = 0; r < runsHere; r++) {
        await open(page);
        const t = await page.evaluate(async (count) => {
          const w = window as any;
          const rows = w.makeRows(count);
          const el = document.getElementById('g')!;
          const now = () => performance.now();
          let t0 = now();
          const grid = w.AurumGrid.createGrid(el, { rowData: rows, columnDefs: w.columnDefs, getRowId: ({ data }: any) => String(data.id), defaultColDef: { sortable: true, filter: true }, animateRows: false });
          await w.paint();
          const firstRender = now() - t0;
          if (!el.querySelector('.agr-row')) throw new Error('no rows painted');

          t0 = now();
          grid.applyColumnState({ state: [{ colId: 'pnl', sort: 'desc' }] });
          await w.paint();
          const sort = now() - t0;

          t0 = now();
          grid.setGridOption('quickFilterText', 'trader17');
          await w.paint();
          const filter = now() - t0;

          t0 = now();
          grid.setGridOption('quickFilterText', '');
          await w.paint();
          const clearFilter = now() - t0;

          t0 = now();
          grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: true }], defaultState: { sort: null } });
          await w.paint();
          const group = now() - t0;
          grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: false }] });
          await w.paint();

          // smooth-scroll the body for 2 seconds, recording every frame
          const vp = el.querySelector('.agr-viewport') as HTMLElement;
          const frames: number[] = [];
          await new Promise<void>((done) => {
            let last = now();
            const start = last;
            const step = () => {
              const t = now();
              frames.push(t - last);
              last = t;
              vp.scrollTop += 120;
              if (t - start < 2000) requestAnimationFrame(step);
              else done();
            };
            requestAnimationFrame(step);
          });
          frames.shift();
          const sorted = [...frames].sort((a, b) => a - b);
          const p95 = sorted[Math.floor(sorted.length * 0.95)];
          const fps = 1000 / (frames.reduce((s, f) => s + f, 0) / frames.length);
          (w as any).grid = grid;
          return { firstRender, sort, filter, clearFilter, group, fps, p95 };
        }, n);
        add('firstRenderMs', t.firstRender);
        add('sortMs', t.sort);
        add('filterMs', t.filter);
        add('clearFilterMs', t.clearFilter);
        add('groupMs', t.group);
        add('scrollAvgFps', t.fps);
        add('scrollP95FrameMs', t.p95);
      }

      // live updates on the last grid: 1,000 changed prices per second (20 batches of 50) for 5 seconds
      let live: { perSec: number; p95: number } | undefined;
      {
        live = await page.evaluate(async (count) => {
          const w = window as any;
          const grid = w.grid;
          let sent = 0;
          const frames: number[] = [];
          const now = () => performance.now();
          const timer = setInterval(() => {
            const update = [];
            for (let i = 0; i < 50; i++) update.push({ ...w.makeRows(1)[0], id: Math.floor(Math.random() * count), price: Math.random() * 500 });
            grid.applyTransactionAsync({ update });
            sent += 50;
          }, 50);
          await new Promise<void>((done) => {
            let last = now();
            const start = last;
            const step = () => {
              const t = now();
              frames.push(t - last);
              last = t;
              if (t - start < 5000) requestAnimationFrame(step);
              else done();
            };
            requestAnimationFrame(step);
          });
          clearInterval(timer);
          frames.shift();
          const s = [...frames].sort((a, b) => a - b);
          return { perSec: sent / 5, p95: s[Math.floor(s.length * 0.95)] };
        }, n);
      }

      const heapNow = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        const { metrics } = await cdp.send('Performance.getMetrics');
        return (metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0) / 1048576;
      };
      const heap = await heapNow();
      // the same rows held without a grid, to separate the grid's own memory from the data's
      await open(page);
      await page.evaluate((count) => { (window as any).keep = (window as any).makeRows(count); }, n);
      const dataOnly = await heapNow();

      const res: Result = {
        rows: n,
        firstRenderMs: median(runs.firstRenderMs),
        sortMs: median(runs.sortMs),
        filterMs: median(runs.filterMs),
        clearFilterMs: median(runs.clearFilterMs),
        groupMs: median(runs.groupMs),
        scrollAvgFps: median(runs.scrollAvgFps),
        scrollP95FrameMs: median(runs.scrollP95FrameMs),
        ...(live ? { liveUpdatesPerSec: live.perSec, liveP95FrameMs: +live.p95.toFixed(1) } : {}),
        heapMB: +heap.toFixed(1),
        dataMB: +dataOnly.toFixed(1),
      };
      results.push(res);
      console.log(JSON.stringify(res));
    }

    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../packages/core/package.json'), 'utf8'));
    mkdirSync(resolve(__dirname, '../reports'), { recursive: true });
    writeFileSync(
      resolve(__dirname, '../reports/benchmark.json'),
      JSON.stringify(
        {
          date: new Date().toISOString(),
          version: pkg.version,
          browser: `${browser.browserType().name()} ${browser.version()}`,
          machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, memoryGB: Math.round(os.totalmem() / 1073741824), os: `${os.type()} ${os.release()}` },
          viewport: '1280×720 grid, 9 columns',
          method: `median of ${RUNS} runs (3 at 1M rows); each time ends after the browser paints the result; live updates are 1,000 changed rows a second for 5 seconds`,
          results,
        },
        null,
        2,
      ),
    );
  });
});
