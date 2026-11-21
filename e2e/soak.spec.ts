/**
 * Soak test: a trading-desk day compressed. A grid with 10,000 rows takes a constant stream of live price
 * updates while users sort, filter, group and scroll, for SOAK_MINUTES (default 2 in CI). Memory (after a
 * forced garbage collection) and the number of DOM nodes are sampled throughout and must stay flat.
 * A second test creates and destroys grids 200 times and checks that nothing is left behind.
 *
 *   SOAK_MINUTES=30 pnpm e2e soak.spec.ts --project=desktop
 *
 * Chromium only (uses the DevTools protocol for heap measurement). Results: test-results/soak.json
 */
import { test, expect, type Page, type CDPSession } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

const UMD = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.umd.js');
const CSS = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.css');
const MINUTES = Number(process.env.SOAK_MINUTES ?? 2);

async function metrics(cdp: CDPSession) {
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics: m } = await cdp.send('Performance.getMetrics');
  const get = (n: string) => m.find((x) => x.name === n)?.value ?? 0;
  return { heapMB: +(get('JSHeapUsedSize') / 1048576).toFixed(2), nodes: get('Nodes'), listeners: get('JSEventListeners') };
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div id="g" style="height:600px;width:1300px"></div></body></html>');
  await page.addStyleTag({ path: CSS });
  await page.addScriptTag({ path: UMD });
  return errors;
}

test.describe('soak', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'heap metrics need the DevTools protocol');

  test(`live updates for ${MINUTES} min while users work: memory and DOM stay flat`, async ({ page }) => {
    test.skip(!process.env.SOAK_MINUTES, 'long-running: set SOAK_MINUTES (the weekly CI job runs 30)');
    test.setTimeout((MINUTES + 3) * 60_000);
    const errors = await open(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.evaluate(() => {
      const A = (window as any).AurumGrid;
      A.registerEnterprise?.();
      const desks = ['Rates', 'FX', 'Credit', 'Equities', 'Commodities'];
      const rows = Array.from({ length: 10_000 }, (_, i) => ({ id: `T${i}`, desk: desks[i % 5], book: `B${i % 40}`, price: 100 + (i % 97), qty: (i % 500) + 1, pnl: 0 }));
      const grid = A.createGrid(document.getElementById('g'), {
        rowData: rows,
        getRowId: ({ data }: any) => data.id,
        columnDefs: [{ field: 'id' }, { field: 'desk', enableRowGroup: true }, { field: 'book' }, { field: 'price', enableCellChangeFlash: true }, { field: 'qty' }, { field: 'pnl', aggFunc: 'sum' }],
        statusBar: true,
        rowSelection: { mode: 'multiRow' },
        formatRules: [{ colId: 'pnl', type: 'colorScale' }],
      });
      (window as any).grid = grid;
      (window as any).updates = 0;
      // 20 batches a second, 50 rows each = 1,000 price changes a second
      (window as any).timer = setInterval(() => {
        const update = [];
        for (let k = 0; k < 50; k++) {
          const r = rows[(Math.random() * rows.length) | 0];
          r.price = +(r.price * (1 + (Math.random() - 0.5) / 100)).toFixed(4);
          r.pnl = +((r.price - 100) * r.qty).toFixed(2);
          update.push({ ...r });
        }
        grid.applyTransactionAsync({ update });
        (window as any).updates += update.length;
      }, 50);
    });
    // what users do between updates, on a loop
    const actions: Array<() => Promise<unknown>> = [
      () => page.evaluate(() => (window as any).grid.applyColumnState({ state: [{ colId: 'pnl', sort: 'desc' }] })),
      () => page.evaluate(() => (window as any).grid.setGridOption('quickFilterText', 'Rates')),
      () => page.evaluate(() => (window as any).grid.setGridOption('quickFilterText', '')),
      () => page.evaluate(() => (window as any).grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: true }] })),
      () => page.evaluate(() => (window as any).grid.expandAll()),
      () => page.evaluate(() => (window as any).grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: false }], defaultState: { sort: null } })),
      () => page.mouse.wheel(0, 3000),
      () => page.mouse.wheel(0, -3000),
      () => page.evaluate(() => { const g = (window as any).grid; g.selectAll(); g.deselectAll(); }),
      () => page.evaluate(() => (window as any).grid.getDataAsCsv().length),
    ];
    await page.mouse.move(600, 300);
    // warm-up minute: caches and JIT settle before the baseline
    const end = Date.now() + MINUTES * 60_000;
    const warm = Date.now() + Math.min(60_000, (MINUTES * 60_000) / 4);
    const samples: Array<{ t: number; heapMB: number; nodes: number; listeners: number; updates: number }> = [];
    let i = 0;
    let nextSample = warm;
    while (Date.now() < end) {
      await actions[i++ % actions.length]();
      await page.waitForTimeout(250);
      if (Date.now() >= nextSample) {
        samples.push({ t: Math.round((Date.now() - (end - MINUTES * 60_000)) / 1000), ...(await metrics(cdp)), updates: await page.evaluate(() => (window as any).updates) });
        nextSample = Date.now() + Math.max(10_000, (MINUTES * 60_000) / 20);
      }
    }
    await page.evaluate(() => clearInterval((window as any).timer));
    await page.evaluate(() => (window as any).grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: false }], defaultState: { sort: null } }));
    await page.evaluate(() => (window as any).grid.setGridOption('quickFilterText', ''));
    await page.waitForTimeout(500);
    samples.push({ t: MINUTES * 60, ...(await metrics(cdp)), updates: await page.evaluate(() => (window as any).updates) });
    const first = samples[0];
    const last = samples[samples.length - 1];
    const peak = Math.max(...samples.map((s) => s.heapMB));
    const report = { minutes: MINUTES, updates: last.updates, userActions: i, baseline: first, end: last, peakHeapMB: peak, heapGrowthPct: +(((last.heapMB - first.heapMB) / first.heapMB) * 100).toFixed(1), samples };
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/soak.json', JSON.stringify(report, null, 2));
    expect(errors).toEqual([]);
    // flat: after GC, memory ends within 15% (+5 MB slack) of the warmed-up baseline, DOM within 15%
    expect(last.heapMB).toBeLessThan(first.heapMB * 1.15 + 5);
    expect(last.nodes).toBeLessThan(first.nodes * 1.15 + 200);
    expect(last.listeners).toBeLessThan(first.listeners * 1.15 + 50);
  });

  test('creating and destroying a grid 200 times leaves nothing behind', async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await open(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const cycle = (n: number) =>
      page.evaluate((count) => {
        const A = (window as any).AurumGrid;
        A.registerEnterprise?.();
        for (let k = 0; k < count; k++) {
          const g = A.createGrid(document.getElementById('g'), {
            rowData: Array.from({ length: 500 }, (_, i) => ({ id: String(i), a: i, b: `x${i}` })),
            columnDefs: [{ field: 'id' }, { field: 'a', aggFunc: 'sum', enableRowGroup: true }, { field: 'b', filter: 'set' }],
            statusBar: true,
            sideBar: true,
            formatRules: [{ colId: 'a', type: 'dataBar' }],
          });
          g.showColumnProfile?.('a');
          g.destroy();
        }
        return document.getElementById('g')!.childElementCount;
      }, n);
    await cycle(20); // warm-up
    const before = await metrics(cdp);
    expect(await cycle(200)).toBe(0);
    // let timers queued by the last grids (announcements, deferred focus) run before measuring
    await page.waitForTimeout(1500);
    const after = await metrics(cdp);
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/soak-lifecycle.json', JSON.stringify({ cycles: 200, before, after }, null, 2));
    expect(errors).toEqual([]);
    expect(after.heapMB).toBeLessThan(before.heapMB + 3);
    expect(after.nodes).toBeLessThan(before.nodes + 100);
    expect(after.listeners).toBeLessThan(before.listeners + 20);
  });
});
