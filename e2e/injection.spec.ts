/**
 * Injection (XSS) tests in a real browser. Every payload tries to set window.__xss.
 * The payloads go into every place the grid shows user data: cells, headers, group rows, totals,
 * tooltips, search highlighting, filters, menus, editors, comments, pivot headers and charts.
 */
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';

const UMD = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.umd.js');
const CSS = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.css');

const PAYLOADS = [
  '<img src=x onerror="window.__xss=1">',
  '<svg onload="window.__xss=1"></svg>',
  '"><script>window.__xss=1</script>',
  "' onmouseover='window.__xss=1' x='",
  'javascript:window.__xss=1',
  '<a href="javascript:window.__xss=1">click</a>',
  '<iframe srcdoc="<script>parent.__xss=1</script>"></iframe>',
  '<style>*{display:none}</style>',
  '{{constructor.constructor("window.__xss=1")()}}',
];

async function setup(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div id="g" style="height:520px;width:1200px"></div><div id="c" style="height:300px;width:600px"></div></body></html>');
  await page.addStyleTag({ path: CSS });
  await page.addScriptTag({ path: UMD });
  return errors;
}

/** Fails if any payload became markup or ran. */
async function assertInert(page: Page) {
  expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
  const bad = await page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll('#g *, #c *, body > *:not(#g):not(#c):not(script):not(style)')) {
      if (['SCRIPT', 'IFRAME'].includes(el.tagName) || (el.tagName === 'IMG' && el.getAttribute('src') === 'x')) found.push(el.tagName);
      for (const a of el.getAttributeNames()) {
        if (a.startsWith('on')) found.push(`${el.tagName}[${a}]`);
        if (/^javascript:/i.test(el.getAttribute(a) ?? '') && ['href', 'src', 'action', 'formaction', 'xlink:href'].includes(a)) found.push(`${el.tagName}[${a}=javascript:]`);
      }
    }
    return found;
  });
  expect(bad).toEqual([]);
}

test('payloads in data, headers, groups, totals, tooltips and search highlight stay text', async ({ page }) => {
  const errors = await setup(page);
  await page.evaluate((P) => {
    const rows = P.flatMap((p, i) => [{ id: `r${i}`, desk: p, note: p, amount: i + 1 }, { id: `s${i}`, desk: p, note: `x ${p} y`, amount: 10 }]);
    (window as any).grid = (window as any).AurumGrid.createGrid(document.getElementById('g'), {
      rowData: rows,
      columnDefs: [
        { field: 'id' },
        { field: 'desk', headerName: P[0], rowGroup: true, hide: true, enableRowGroup: true, filter: 'set' },
        { field: 'note', headerName: P[1], tooltipField: 'note', filter: 'set', editable: true, cellEditor: 'richSelect', cellEditorParams: { values: P } },
        { field: 'amount', aggFunc: 'sum', headerName: P[2] },
        { headerName: P[3], valueGetter: (p: any) => p.data?.note, cellRenderer: (p: any) => p.value },
      ],
      groupDefaultExpanded: -1,
      grandTotalRow: 'bottom',
      highlightQuickFilterMatches: true,
      tooltipShowDelay: 0,
      statusBar: true,
      ariaLabel: P[4],
    });
  }, PAYLOADS);
  await assertInert(page);
  await expect(page.locator('#g').getByText(PAYLOADS[0]).first()).toBeVisible();

  await page.evaluate(() => (window as any).grid.setGridOption('quickFilterText', 'img'));
  await expect(page.locator('.agr-match').first()).toBeVisible();
  await assertInert(page);
  await page.evaluate(() => (window as any).grid.setGridOption('quickFilterText', ''));

  const noteCell = page.locator('.agr-cell[data-col-id="note"]').filter({ hasText: 'onerror' }).first();
  await noteCell.hover();
  await expect(page.locator('.agr-tooltip')).toBeVisible();
  await assertInert(page);

  // set filter popup lists the payload values
  await page.locator('.agr-header-cell[data-col-id="note"] .agr-header-filter-btn, .agr-header-cell[data-col-id="note"] [aria-label*="ilter"]').first().click();
  await expect(page.locator('.agr-popup').first()).toBeVisible();
  await assertInert(page);
  await page.keyboard.press('Escape');

  // column menu
  await page.locator('.agr-header-cell[data-col-id="note"] .agr-header-menu-btn, .agr-header-cell[data-col-id="note"] [aria-label*="enu"]').first().click();
  await assertInert(page);
  await page.keyboard.press('Escape');

  // rich select editor shows payloads as options
  await noteCell.dblclick();
  await expect(page.getByRole('option').first()).toBeVisible();
  await assertInert(page);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('payloads in comments, pivot headers, CSV export and charts stay inert', async ({ page }) => {
  const errors = await setup(page);
  const csv = await page.evaluate((P) => {
    const A = (window as any).AurumGrid;
    const rows = P.map((p, i) => ({ id: `r${i}`, desk: p, ccy: P[(i + 1) % P.length], amount: i + 1 }));
    const grid = A.createGrid(document.getElementById('g'), {
      rowData: rows,
      columnDefs: [{ field: 'id' }, { field: 'desk', enableRowGroup: true, enablePivot: true }, { field: 'ccy', enablePivot: true }, { field: 'amount', enableValue: true, aggFunc: 'sum' }],
    });
    const comments = A.createCellComments(grid, { user: () => P[0], prompt: () => null });
    comments.add?.('r0', 'desk', P[1]);
    A.createChart(document.getElementById('c'), {
      type: 'bar', title: P[2], data: rows, xKey: 'desk', series: [{ yKey: 'amount', name: P[3] }],
    });
    const out = grid.getDataAsCsv();
    grid.setGridOption('pivotMode', true);
    grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: true }, { colId: 'ccy', pivot: true }, { colId: 'amount', aggFunc: 'sum' }] });
    return out;
  }, PAYLOADS);
  await assertInert(page);
  // spreadsheet formula injection: no exported cell starts with = + - @
  for (const line of csv.split(/\r?\n/).slice(1)) {
    for (const cell of line.split(',')) expect(cell.replace(/^"/, '')).not.toMatch(/^[=+\-@]/);
  }
  await page.locator('#c').hover();
  await page.mouse.move(150, 650);
  await page.mouse.move(300, 700);
  await assertInert(page);
  expect(errors).toEqual([]);
});

test('links built with the h() helper from cell data never get a javascript: or HTML data: URL', async ({ page }) => {
  await setup(page);
  const bad = ['javascript:window.__xss=1', 'JaVaScRiPt:window.__xss=1', ' javascript:window.__xss=1', 'java\tscript:window.__xss=1', '\u0001javascript:window.__xss=1', 'vbscript:x', 'data:text/html,<script>parent.__xss=1</script>'];
  await page.evaluate((links) => {
    const A = (window as any).AurumGrid;
    A.createGrid(document.getElementById('g'), {
      rowData: [...links, 'https://example.com/ok'].map((link) => ({ link })),
      columnDefs: [{ field: 'link', cellRenderer: (p: any) => A.h('a', { href: p.value, text: 'open', class: 'lnk' }) }],
    });
  }, bad);
  const links = page.locator('#g a.lnk');
  await expect(links).toHaveCount(bad.length + 1);
  const hrefs = await links.evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  expect(hrefs.slice(0, bad.length)).toEqual(bad.map(() => null)); // unsafe URL dropped
  expect(hrefs[bad.length]).toBe('https://example.com/ok');
  for (const a of await links.all()) await a.click({ modifiers: ['ControlOrMeta'] }).catch(() => undefined);
  await assertInert(page);
});

test('control: the detector does catch a real injection (so the passes above mean something)', async ({ page }) => {
  await setup(page);
  await page.evaluate((p) => {
    // Deliberately unsafe, to prove assertInert notices. The library never does this.
    document.getElementById('g')!.insertAdjacentHTML('beforeend', p);
  }, PAYLOADS[0]);
  await page.waitForFunction(() => (window as any).__xss === 1);
  await expect(assertInert(page)).rejects.toThrow();
});

test('zip bomb: a ~200 KB workbook that claims 100 bytes but expands to 200 MB is stopped in a real browser', async ({ page }) => {
  await setup(page);
  const { deflateRawSync } = await import('node:zlib');
  const data = Buffer.alloc(200 * 1024 * 1024);
  const comp = deflateRawSync(data, { level: 9 });
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(100, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(100, 24); central.writeUInt16LE(name.length, 28);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(46 + name.length, 12); eocd.writeUInt32LE(30 + name.length + comp.length, 16);
  const zip = Buffer.concat([local, name, comp, central, name, eocd]);
  expect(zip.length).toBeLessThan(300_000);
  const res = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const t0 = performance.now();
    try {
      await (window as any).AurumGrid.readWorkbook(bytes);
      return { ok: true, ms: performance.now() - t0 };
    } catch (e) {
      return { ok: false, msg: String(e), ms: performance.now() - t0 };
    }
  }, zip.toString('base64'));
  expect(res.ok).toBe(false);
  expect(res.msg).toMatch(/more data than it declares/);
  expect(res.ms).toBeLessThan(2000);
});

test('payloads in explain, compare, column insights, colour rules and the data check stay inert', async ({ page }) => {
  const errors = await setup(page);
  await page.evaluate((P) => {
    const A = (window as any).AurumGrid;
    const rows = P.map((p, i) => ({ id: `r${i}`, desk: p, note: ` ${p} `, amount: i + 1 }));
    const grid = A.createGrid(document.getElementById('g'), {
      rowData: rows,
      getRowId: ({ data }: any) => data.id,
      statusBar: true,
      columnDefs: [{ field: 'id' }, { field: 'desk', rowGroup: true, hide: true, headerName: P[0] }, { field: 'note', headerName: P[1] }, { field: 'amount', aggFunc: 'sum' }],
      groupDefaultExpanded: -1,
      formatRules: [{ colId: 'amount', type: 'greaterThan', value: 2, style: { background: P[0] } }, { colId: 'amount', type: 'dataBar', color: P[3] }],
    });
    (window as any).grid = grid;
    grid.showCellExplanation({ rowNode: grid.getDisplayedRowAtIndex(0), colKey: 'amount' });
    grid.compareWith(rows.map((r: any) => ({ ...r, note: P[2], amount: r.amount + 1 })).slice(1).concat([{ id: P[4], desk: P[5], note: P[6], amount: 1 }]));
  }, PAYLOADS);
  await assertInert(page);
  await page.evaluate(() => (window as any).grid.showColumnProfile('note'));
  await assertInert(page);
  await page.evaluate(() => (window as any).grid.showFormatRules('amount'));
  await assertInert(page);
  await page.evaluate(() => (window as any).grid.showDataQuality({ required: ['note'], unique: ['note'] }));
  await assertInert(page);
  const csv = await page.evaluate(() => (window as any).grid.getComparisonCsv());
  for (const line of csv.split(/\r?\n/).slice(1)) for (const cell of line.split(',')) expect(cell.replace(/^"/, '')).not.toMatch(/^[=+\-@\t\r]/);
  expect(errors).toEqual([]);
});
