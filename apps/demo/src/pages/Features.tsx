import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { compileFormula, createGrid, writeClipboard, type AnyColDef, type ColDef, type Grid, type IDatasource } from '@aurum-grid/core';
import { enablePdfShaping } from '@aurum-grid/enterprise';
import { PageHeader, GridView, Btn, Select, Field, Toggle, Panel } from '../components';
import { Playground, CodeBlock, type ExampleFn } from '../playground';
import { ImportStudio } from '../import-studio';
import { makeTrades, rng, type Trade } from '../data';
import { McpGuide } from '../mcp-guide';
import { FrameworkTabs } from '../frameworks';
import { ENTERPRISE_EXAMPLES } from '../editions';
import { FEATURE_GUIDES } from '../feature-guides';
import { FEATURE_CLIPS, clipUrl } from '../videos';
import { useTheme } from '../theme';
import { useToast } from '../toast';

/* ------------------------------------------------------------------ */

function Example({ title, children, controls, note }: { title: string; children: ReactNode; controls?: ReactNode; note?: ReactNode }) {
  return (
    <Panel title={title} actions={controls} id="feature">
      {children}
      {note && <p className="hint">{note}</p>}
    </Panel>
  );
}

/** Columns fill each example's width (and shrink, down to a minimum, on small screens). */
const FIT = { type: 'fitGridWidth' } as const;

const money = (v: unknown) => (typeof v === 'number' ? Math.round(v).toLocaleString('en-GB') : '');

/* ---------------- tree data ---------------- */
interface FileRow { path: string[]; size: number; modified: string; kind: string }
function TreeExample() {
  const rows = useMemo<FileRow[]>(() => {
    const out: FileRow[] = [];
    const r = rng(3);
    const dirs: Record<string, string[]> = { src: ['grid.ts', 'row-model.ts', 'themes.ts', 'filters.ts'], 'src/enterprise': ['pivot.ts', 'range.ts', 'excel.ts'], docs: ['guide.md', 'api.md'], tests: ['grid.test.ts', 'pivot.test.ts'] };
    for (const [dir, files] of Object.entries(dirs)) for (const f of files) {
      out.push({ path: ['aurum-grid', ...dir.split('/'), f], size: Math.round(2 + r() * 80) * 1024, modified: `2026-10-${String(1 + Math.floor(r() * 23)).padStart(2, '0')}`, kind: f.split('.').pop()! });
    }
    return out;
  }, []);
  return (
    <Example title="Tree data" note="Folders are created from each row's path. Sizes roll up with aggFunc: 'sum'. Use ←/→ on the hierarchy column to collapse and expand.">
      <div style={{ height: 380 }}>
        <GridView<FileRow> autoSizeStrategy={FIT} height="100%" rowData={rows} treeData getDataPath={(d) => d.path} groupDefaultExpanded={-1}
          autoGroupColumnDef={{ headerName: 'File', width: 280 }}
          columnDefs={[{ field: 'size', type: 'numericColumn', aggFunc: 'sum', valueFormatter: (p) => (typeof p.value === 'number' ? `${(p.value / 1024).toFixed(0)} KB` : '') }, { field: 'kind', width: 90 }, { field: 'modified', width: 120 }]} />
      </div>
    </Example>
  );
}

/* ---------------- grouping ---------------- */
function GroupingExample() {
  const rows = useMemo(() => makeTrades(3000, 4), []);
  const cols = useMemo<ColDef<Trade>[]>(() => [
    { field: 'desk', rowGroup: true, enableRowGroup: true, hide: true },
    { field: 'region', rowGroup: true, enableRowGroup: true, hide: true },
    { field: 'trader', enableRowGroup: true }, { field: 'currency', enableRowGroup: true }, { field: 'instrument' },
    { field: 'quantity', type: 'numericColumn', aggFunc: 'sum', valueFormatter: (p) => money(p.value) },
    { field: 'pnl', headerName: 'P&L', type: 'numericColumn', aggFunc: 'sum', valueFormatter: (p) => money(p.value), cellClassRules: { 'num-pos': (p) => (p.value as number) > 0, 'num-neg': (p) => (p.value as number) < 0 } },
    { field: 'price', type: 'numericColumn', aggFunc: 'avg', valueFormatter: (p) => (typeof p.value === 'number' ? p.value.toFixed(2) : '') },
  ], []);
  return (
    <Example title="Grouping & aggregation" note="Drag a column header into the bar above the grid to add a grouping level; remove a level with its ×. Group rows show sum, average and count.">
      <div style={{ height: 420 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} columnDefs={cols} rowGroupPanelShow="always" groupDefaultExpanded={1} statusBar
          defaultColDef={{ sortable: true, resizable: true }} autoGroupColumnDef={{ headerName: 'Desk / Region', width: 220 }} />
      </div>
    </Example>
  );
}

/* ---------------- pivot ---------------- */
function PivotExample() {
  const rows = useMemo(() => makeTrades(2000, 9), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [on, setOn] = useState(true);
  const [pivotBy, setPivotBy] = useState('region');
  const [agg, setAgg] = useState<'sum' | 'avg' | 'count'>('sum');
  useEffect(() => {
    if (!api) return;
    if (on) api.setPivotMode(true, { rows: ['desk'], columns: [pivotBy], values: [{ colId: 'pnl', aggFunc: agg }], totals: true });
    else api.setPivotMode(false);
  }, [api, on, pivotBy, agg]);
  const cols = useMemo<ColDef<Trade>[]>(() => [{ field: 'desk' }, { field: 'region' }, { field: 'currency' }, { field: 'side' }, { field: 'pnl', headerName: 'P&L', type: 'numericColumn' }], []);
  return (
    <Example title="Pivoting" controls={
      <>
        <Toggle pressed={on} onChange={setOn}>Pivot mode</Toggle>
        <Select label="Columns:" value={pivotBy} onChange={(e) => setPivotBy(e.target.value)} options={[{ value: 'region', label: 'Region' }, { value: 'currency', label: 'Currency' }, { value: 'side', label: 'Side' }]} />
        <Select label="Value:" value={agg} onChange={(e) => setAgg(e.target.value as 'sum')} options={[{ value: 'sum', label: 'Sum of P&L' }, { value: 'avg', label: 'Average P&L' }, { value: 'count', label: 'Count' }]} />
      </>
    } note="Rows are desks, columns are the pivot values, with a total column. Turning pivot mode off restores the original columns and rows.">
      <div style={{ height: 300 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} columnDefs={cols} onReady={setApi}
          defaultColDef={{ valueFormatter: (p) => (typeof p.value === 'number' ? money(p.value) : String(p.value ?? '')), resizable: true, sortable: true }} />
      </div>
    </Example>
  );
}

/* ---------------- formulas ---------------- */
interface Product { sku: string; name: string; quantity: number; price: number; discount: number; check?: string }
function FormulaExample() {
  const rows = useMemo<Product[]>(() => ['Widget', 'Gadget', 'Sprocket', 'Flange', 'Gizmo', 'Bracket'].map((n, i) => ({
    sku: `SKU-${100 + i}`, name: n, quantity: 5 + i * 7, price: 9.5 + i * 3.25, discount: (i % 3) * 0.05,
    check: i === 0 ? '=SUM(C1:C5)' : i === 1 ? '=IF(price > 12, "premium", "standard")' : '',
  })), []);
  const [formula, setFormula] = useState('=ROUND(quantity*price*(1-discount), 2)');
  const [applied, setApplied] = useState(formula);
  const [error, setError] = useState<string | null>(null);
  const cols = useMemo<ColDef<Product>[]>(() => [
    { field: 'sku', width: 100 }, { field: 'name', width: 120 },
    { field: 'quantity', type: 'numericColumn', editable: true, width: 100 },
    { field: 'price', type: 'numericColumn', editable: true, width: 100 },
    { field: 'discount', type: 'numericColumn', editable: true, width: 100, validator: (v) => (typeof v === 'number' && v >= 0 && v < 1 ? null : 'Between 0 and 0.99') },
    { colId: 'total', headerName: 'Calculated', formula: applied, type: 'numericColumn', width: 140, cellClass: 'num-pos' },
    { field: 'check', headerName: 'Notes (cell formulas)', editable: true, width: 190 },
  ], [applied]);
  const apply = () => {
    try {
      compileFormula(formula);
      setApplied(formula);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Example title="Formulas & calculated columns" note={<>Column formulas reference fields by name. In the <b>Notes</b> column, type <kbd>=</kbd> to start a cell formula: <code>=SUM(C1:C5)</code> adds quantities (A1 references: columns in order, rows in data order); the editor suggests functions and shows the result as you type. Open any column menu → <b>Add calculated column…</b> to make your own. Formulas are parsed, never eval'd.</>}>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); apply(); }} style={{ marginBottom: 10 }}>
        <Field label="Formula:">{(id) => <input id={id} className="control" style={{ width: 'min(380px, calc(100vw - 150px))' }} value={formula} onChange={(e) => setFormula(e.target.value)} spellCheck={false} aria-invalid={!!error} />}</Field>
        <Btn type="submit" variant="primary">Apply formula</Btn>
        {error && <span className="fail" role="alert">{error}</span>}
      </form>
      <div style={{ height: 300 }}><GridView<Product> autoSizeStrategy={FIT} height="100%" rowData={rows} columnDefs={cols} getRowId={({ data }) => data.sku} enableCellChangeFlash cellFormulas enableCalculatedColumns /></div>
    </Example>
  );
}

/* ---------------- row dragging ---------------- */
interface Item { id: string; task: string; owner: string; points: number }
function RowDragExample() {
  const [rows] = useState<Item[]>(() => ['Write release notes', 'Fix pivot totals', 'Audit focus styles', 'Bench 1M rows', 'Record demo video', 'Publish docs'].map((t, i) => ({ id: `I${i + 1}`, task: t, owner: ['Maya', 'Ravi', 'Elif', 'Kai'][i % 4], points: [3, 5, 2, 8, 1, 3][i] })));
  const [order, setOrder] = useState(rows.map((r) => r.id));
  const [api, setApi] = useState<Grid<Item> | null>(null);
  return (
    <Example title="Row dragging" controls={<Btn onClick={() => api?.setSortModel([{ colId: 'points', sort: 'desc' }])}>Sort by points (blocks dragging)</Btn>}
      note="Grab ⋮⋮ and drag: a solid preview follows the pointer and a labelled line shows where the row will land. While sorted, the drop target turns red and explains why. Keyboard: focus a row and press Alt+Shift+↑/↓. Escape cancels a drag.">
      <div style={{ height: 300 }}>
        <GridView<Item> autoSizeStrategy={FIT} height="100%" rowData={rows} getRowId={({ data }) => data.id} rowDragManaged suppressMoveWhenRowDragging onReady={setApi}
          columnDefs={[{ field: 'task', rowDrag: true, width: 260 }, { field: 'owner', width: 120 }, { field: 'points', type: 'numericColumn', width: 110 }]}
          onRowDragEnd={(e) => setOrder(e.api.getRowData().map((r) => r.id))} />
      </div>
      <p className="hint" data-testid="drag-order">Data order: {order.join(' → ')}</p>
    </Example>
  );
}

/* ---------------- saved views ---------------- */
function SavedViewsExample() {
  const rows = useMemo(() => makeTrades(500, 12), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [views, setViews] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [shared, setShared] = useState('');
  const toast = useToast();
  const refresh = () => setViews(api?.listViews().map((v) => v.name) ?? []);
  useEffect(() => setViews(api?.listViews().map((v) => v.name) ?? []), [api]);
  // Opening a shared link (#/features?view=agv1…) imports and applies the view.
  useEffect(() => {
    if (!api) return;
    const token = new URLSearchParams(location.hash.split('?')[1] ?? '').get('view');
    if (!token) return;
    try {
      const v = api.importView(token, { apply: true });
      history.replaceState(null, '', `${location.pathname}${location.search}#/features?f=views`);
      setViews(api.listViews().map((x) => x.name));
      toast(`Opened shared view "${v.name}".`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);
  const share = async (v: string) => {
    if (!api) return;
    const link = `${location.origin}${location.pathname}#/features?f=views&view=${api.exportView(v)}`;
    try {
      await writeClipboard(link);
      toast(`Link to "${v}" copied. Anyone with Aurum Grid open at that link gets the same view.`, 'success');
    } catch {
      setShared(link);
      toast('Copying is blocked here. The link is in the "Paste a shared view" box; copy it from there.', 'error');
    }
  };
  return (
    <Example title="Saved views" controls={
      <>
        <Field label="Name:">{(id) => <input id={id} className="control" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Big FX trades" />}</Field>
        <Btn disabled={!name.trim()} onClick={() => { api?.saveView(name); refresh(); setName(''); }}>Save view</Btn>
        <Field label="Paste a shared view:">{(id) => <input id={id} className="control" value={shared} onChange={(e) => setShared(e.target.value)} placeholder="agv1… or a link" data-testid="views-import-text" />}</Field>
        <Btn disabled={!shared.trim()} data-testid="views-import" onClick={() => {
          try {
            const text = shared.includes('view=') ? new URLSearchParams(shared.split('?')[1] ?? '').get('view') ?? '' : shared;
            const v = api?.importView(text, { apply: true });
            refresh();
            setShared('');
            if (v) toast(`Imported "${v.name}".`, 'success');
          } catch (e) {
            toast((e as Error).message, 'error');
          }
        }}>Import</Btn>
      </>
    } note="A view stores column order, widths, visibility, pinning, sort, filters and grouping. Views persist in this browser; Share copies a link that opens the same view for a colleague.">
      <div className="chip-row" style={{ marginBottom: 10 }}>
        {views.length === 0 && <span className="hint" style={{ margin: 0 }}>Change the sort, filters or columns, then save a view.</span>}
        {views.map((v) => (
          <span key={v} className="chip">
            <button type="button" className="chip-x" style={{ fontSize: 12 }} onClick={() => api?.applyView(v)}>{v}</button>
            <button type="button" className="chip-x" style={{ fontSize: 12 }} aria-label={`Copy a link to view ${v}`} data-testid="views-share" onClick={() => void share(v)}>Share</button>
            <button type="button" className="chip-x" aria-label={`Delete view ${v}`} onClick={() => { api?.deleteView(v); setViews(api?.listViews().map((x) => x.name) ?? []); }}>×</button>
          </span>
        ))}
      </div>
      <div style={{ height: 320 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} onReady={setApi} gridKey="features-views" defaultColDef={{ sortable: true, resizable: true }}
          columnDefs={[{ field: 'tradeId', width: 110 }, { field: 'desk', filter: 'set', width: 120 }, { field: 'region', filter: 'set', width: 120 }, { field: 'trader', width: 130 }, { field: 'pnl', type: 'numericColumn', width: 120 }, { field: 'status', width: 120 }]} />
      </div>
    </Example>
  );
}

/* ---------------- master / detail ---------------- */
interface Order { id: string; customer: string; date: string; total: number; lines: Array<{ sku: string; item: string; qty: number; price: number }> }
function MasterDetailExample() {
  const { tokens } = useTheme();
  const rows = useMemo<Order[]>(() => {
    const r = rng(8);
    return Array.from({ length: 30 }, (_, i) => {
      const lines = Array.from({ length: 2 + Math.floor(r() * 4) }, (_, j) => ({ sku: `S-${i}${j}`, item: ['Licence', 'Support', 'Training', 'Consulting'][j % 4], qty: 1 + Math.floor(r() * 9), price: 50 * (1 + Math.floor(r() * 10)) }));
      return { id: `ORD-${1000 + i}`, customer: ['Acme Ltd', 'Globex', 'Initech', 'Umbrella', 'Hooli'][i % 5], date: `2026-09-${String(1 + (i % 28)).padStart(2, '0')}`, total: lines.reduce((s, l) => s + l.qty * l.price, 0), lines };
    });
  }, []);
  return (
    <Example title="Master / detail" note="Each order expands to a nested Aurum Grid with its line items. Press Enter on a focused order to toggle it.">
      <div style={{ height: 420 }}>
        <GridView<Order> autoSizeStrategy={FIT} height="100%" rowData={rows} masterDetail detailRowHeight={190} getRowId={({ data }) => data.id}
          columnDefs={[{ field: 'id', headerName: 'Order', width: 150 }, { field: 'customer', width: 150 }, { field: 'date', width: 120 }, { field: 'total', type: 'numericColumn', valueFormatter: (p) => `£${money(p.value)}` }]}
          detailCellRenderer={({ data }) => {
            const el = document.createElement('div');
            el.style.height = '160px';
            const g = createGrid(el, {
              theme: tokens, rowData: data.lines, ariaLabel: `Lines for ${data.id}`,
              columnDefs: [{ field: 'sku', width: 90 }, { field: 'item', width: 130 }, { field: 'qty', type: 'numericColumn', width: 80 }, { field: 'price', type: 'numericColumn', width: 90 }, { colId: 'amount', headerName: 'Amount', formula: '=qty*price', type: 'numericColumn', width: 110 }],
            });
            return { element: el, destroy: () => g.destroy() };
          }} />
      </div>
    </Example>
  );
}

/* ---------------- selection & clipboard ---------------- */
function SelectionExample() {
  const rows = useMemo(() => makeTrades(200, 14), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [info, setInfo] = useState('Drag across cells to select a range. Ctrl+C copies it; Ctrl+V pastes into editable cells.');
  useEffect(() => {
    if (!api) return;
    const off1 = api.addEventListener('rangeSelectionChanged', () => {
      const a = api.getRangeAggregates();
      setInfo(a ? `Range: ${a.count} cells, sum ${a.sum.toLocaleString()}, average ${(a.avg ?? 0).toFixed(2)}` : 'No range selected');
    });
    const off2 = api.addEventListener('selectionChanged', () => setInfo(`${api.getSelectedNodes().length} rows selected`));
    return () => { off1(); off2(); };
  }, [api]);
  return (
    <Example title="Selection, ranges & clipboard" controls={
      <>
        <Btn onClick={() => api?.selectAllFiltered()}>Select all</Btn>
        <Btn onClick={() => api?.deselectAll()}>Clear</Btn>
        <Btn onClick={() => api?.addCellRange({ rowStartIndex: 0, rowEndIndex: 4, columnStart: 'quantity', columnEnd: 'pnl' })}>Select a range</Btn>
        <Btn onClick={async () => setInfo(`Copied:\n${await api!.copySelectedRowsToClipboard({ includeHeaders: true })}`.slice(0, 200))} disabled={!api}>Copy selected rows</Btn>
      </>
    } note="Click, Ctrl+click and Shift+click select rows; the header checkbox selects all filtered rows. Space toggles the focused row.">
      <p className="ask-result" role="status" style={{ whiteSpace: 'pre-wrap' }}>{info}</p>
      <div style={{ height: 340 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} onReady={setApi} rowSelection="multiple" statusBar getRowId={({ data }) => data.tradeId}
          columnDefs={[{ field: 'tradeId', checkboxSelection: true, headerCheckboxSelection: true, width: 140 }, { field: 'desk', width: 110 }, { field: 'quantity', type: 'numericColumn', editable: true }, { field: 'price', type: 'numericColumn', editable: true }, { field: 'pnl', type: 'numericColumn', editable: true }]} />
      </div>
    </Example>
  );
}

/* ---------------- filtering ---------------- */
// Filters open from each header's funnel icon. No always-visible filter row (floatingFilter stays off).
const FILTER_DEFAULTS: ColDef<Trade> = { sortable: true, resizable: true };
const FILTER_COLUMNS: AnyColDef<Trade>[] = [
  { field: 'tradeId', width: 120 }, { field: 'desk', filter: 'text', width: 130 }, { field: 'instrument', width: 140 },
  { field: 'quantity', type: 'numericColumn', filter: 'number', width: 130 }, { field: 'pnl', type: 'numericColumn', filter: 'number', width: 130 },
  { field: 'tradeDate', filter: 'date', width: 140 }, { field: 'status', filter: 'text', width: 130 },
];

function FilteringExample() {
  const rows = useMemo(() => makeTrades(5000, 15), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [expr, setExpr] = useState('');
  const [count, setCount] = useState(rows.length);
  useEffect(() => {
    if (!api) return;
    return api.addEventListener('filterChanged', () => {
      setExpr(typeof api.getAdvancedFilterExpression === 'function' ? api.getAdvancedFilterExpression() : '');
      setCount(api.getFilteredSortedLeaves().length);
    });
  }, [api]);
  return (
    <Example title="Filtering" controls={
      <>
        {typeof api?.showAdvancedFilterBuilder === 'function' && (
          <Btn onClick={(e) => api.showAdvancedFilterBuilder(e.currentTarget)}>Advanced filter<span className="edition-badge is-small" title="Needs @aurum-grid/enterprise (free, MIT)"><span aria-hidden="true">Ent</span><span className="vh"> (Enterprise)</span></span></Btn>
        )}
        <Btn onClick={() => { api?.setFilterModel(null); api?.setAdvancedFilterModel?.(null); }}>Clear all</Btn>
      </>
    } note="Click the funnel on any column header: tick the values you want, or open the rules to write conditions like greater than 50,000. Each column combines two conditions with AND / OR. Text, number and date filters are free; the set filter and the advanced filter builder need Enterprise.">
      <p className="hint" role="status">{count.toLocaleString()} of {rows.length.toLocaleString()} rows{expr ? ` · Advanced: ${expr}` : ''}</p>
      <div style={{ height: 380 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} onReady={setApi} defaultColDef={FILTER_DEFAULTS}
          columnDefs={FILTER_COLUMNS} />
      </div>
    </Example>
  );
}

/* ---------------- exports ---------------- */
/** A PDF with your own TrueType font (any script, including Arabic right-to-left) and a logo in the header. */
/** Full text shaping for the Indic scripts in the demo PDF (harfbuzzjs, loaded on first use). */
let shapingReady: Promise<unknown> | null = null;
function loadShaping() {
  shapingReady ??= Promise.all([import('harfbuzzjs'), import('harfbuzzjs/dist/harfbuzz-subset.wasm?url')])
    .then(([harfbuzz, wasm]) => enablePdfShaping({ harfbuzz: harfbuzz as never, subsetWasm: wasm.default }))
    .catch(() => null); // without it, the PDF still exports (Indic letters unjoined)
  return shapingReady;
}

async function exportWorldPdf(api: Grid<Trade>) {
  const base = import.meta.env.BASE_URL ?? '/';
  const font = (name: string) => fetch(`${base}fonts/${name}`).then((r) => r.arrayBuffer());
  const [dejavu, deva, kannada, logo] = await Promise.all([
    font('DejaVuSans.ttf'),
    font('NotoSansDevanagari.ttf'),
    font('NotoSansKannada.ttf'),
    fetch(`${base}favicon.png`).then((r) => r.blob()).then((b) => new Promise<string>((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.readAsDataURL(b);
    })),
    loadShaping(),
  ]);
  api.exportDataAsPdf({
    fileName: 'trades-world.pdf',
    // each piece of text uses the font that has its letters
    fonts: [{ family: 'DejaVu Sans', faces: [{ data: dejavu }] }, { family: 'Noto Sans Devanagari', faces: [{ data: deva }] }, { family: 'Noto Sans Kannada', faces: [{ data: kannada }] }],
    defaultCellStyle: { fontFamily: 'DejaVu Sans' },
    documentTitle: 'Trades · Geschäfte · Сделки · Συναλλαγές · الصفقات',
    documentSubtitle: 'व्यापार रिपोर्ट · ವಹಿವಾಟು ವರದಿ',
    headerFooterConfig: { all: { header: [{ value: 'Aurum Grid', image: { id: 'logo', base64: logo, imageType: 'png', height: 14 } }], footer: [{ value: 'Page &[Page] of &[Pages]', position: 'Right' }] } },
  } as never);
}

function ExportExample() {
  const rows = useMemo(() => makeTrades(25, 16), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [fmt, setFmt] = useState<'csv' | 'json' | 'xml'>('csv');
  const [text, setText] = useState('');
  useEffect(() => {
    if (!api) return;
    const update = () => setText(fmt === 'csv' ? api.getDataAsCsv() : fmt === 'json' ? api.getDataAsJson() : api.getDataAsXml({ rootTag: 'trades', rowTag: 'trade' }));
    update();
    const offs = ['modelUpdated', 'cellValueChanged'].map((t) => api.addEventListener(t as never, update));
    return () => offs.forEach((f) => f());
  }, [api, fmt]);
  return (
    <Example title="Exports" controls={
      <>
        <Select label="Preview:" value={fmt} onChange={(e) => setFmt(e.target.value as 'csv')} options={[{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }, { value: 'xml', label: 'XML' }]} />
        <Btn onClick={() => api?.exportDataAsCsv({ fileName: 'trades.csv' })}>Download CSV</Btn>
        {typeof api?.exportDataAsExcel === 'function' && (
          <Btn onClick={() => api.exportDataAsExcel({ fileName: 'trades.xlsx' })}>Download Excel<span className="edition-badge is-small" title="Needs @aurum-grid/enterprise (free, MIT)"><span aria-hidden="true">Ent</span><span className="vh"> (Enterprise)</span></span></Btn>
        )}
        <Btn className="print-btn" onClick={() => api?.exportDataAsPdf({ documentTitle: 'Trades', fileName: 'trades.pdf' })}>Download PDF</Btn>
        {typeof api?.exportDataAsPdf === 'function' && (
          <Btn onClick={() => void exportWorldPdf(api)}>PDF in any language, with a logo<span className="edition-badge is-small" title="Needs @aurum-grid/enterprise (free, MIT)"><span aria-hidden="true">Ent</span><span className="vh"> (Enterprise)</span></span></Btn>
        )}
      </>
    } note="Exports follow the grid's current filters, sort and visible columns. CSV cells that begin with = + − @ are escaped against formula injection.">
      <div className="cols-2">
        <div style={{ height: 300 }}><GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} onReady={setApi} defaultColDef={{ sortable: true }} columnDefs={[{ field: 'tradeId' }, { field: 'desk' }, { field: 'quantity', type: 'numericColumn', editable: true }, { field: 'pnl', type: 'numericColumn' }]} /></div>
        <pre className="pre" tabIndex={0} aria-label={`${fmt.toUpperCase()} preview`} style={{ maxHeight: 300 }}>{text.slice(0, 4000)}</pre>
      </div>
    </Example>
  );
}

/* ---------------- infinite ---------------- */
function InfiniteExample() {
  const [latency, setLatency] = useState(400);
  const [fail, setFail] = useState(false);
  const failRef = useRef(fail);
  failRef.current = fail;
  const latRef = useRef(latency);
  latRef.current = latency;
  const all = useMemo(() => makeTrades(100_000, 17), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const datasource = useMemo<IDatasource<Trade>>(() => ({
    getRows(p) {
      setTimeout(() => {
        if (failRef.current) return p.failCallback(new Error('Server returned 503'));
        let data = all;
        for (const s of [...p.sortModel].reverse()) data = [...data].sort((a, b) => { const x = a[s.colId as keyof Trade] as string | number; const y = b[s.colId as keyof Trade] as string | number; return (x > y ? 1 : x < y ? -1 : 0) * (s.sort === 'desc' ? -1 : 1); });
        p.successCallback(data.slice(p.startRow, p.endRow), data.length);
      }, latRef.current);
    },
  }), [all]);
  return (
    <Example title="Infinite scrolling (server data)" controls={
      <>
        <Field label={`Latency: ${latency} ms`}>{(id) => <input id={id} type="range" min={0} max={2000} step={100} value={latency} onChange={(e) => setLatency(Number(e.target.value))} />}</Field>
        <Toggle pressed={fail} onChange={setFail}>Simulate server errors</Toggle>
        <Btn onClick={() => api?.purgeInfiniteCache()}>Reload</Btn>
      </>
    } note="Rows load in blocks of 100 as you scroll; sorting is sent to the server. With errors on, failed blocks show a retry action instead of blank rows.">
      <div style={{ height: 360 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowModelType="infinite" datasource={datasource} cacheBlockSize={100} onReady={setApi} statusBar getRowId={({ data }) => data.tradeId}
          columnDefs={[{ field: 'tradeId', width: 120 }, { field: 'desk', width: 120 }, { field: 'trader', width: 130 }, { field: 'pnl', type: 'numericColumn', width: 120 }, { field: 'tradeDate', width: 130 }]} />
      </div>
    </Example>
  );
}

/* ---------------- editing ---------------- */
function EditingExample() {
  const rows = useMemo(() => makeTrades(40, 18), []);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [batch, setBatch] = useState(false);
  const [pending, setPending] = useState(0);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!api) return;
    const offs = [
      api.addEventListener('pendingEditsChanged', (e) => setPending(Number(e.count ?? 0))),
      api.addEventListener('cellEditRejected', (e) => setMsg(`Rejected: ${String(e.message)}`)),
      api.addEventListener('cellValueChanged', (e) => setMsg(`${e.colId} changed from ${String(e.oldValue)} to ${String(e.newValue)}`)),
    ];
    return () => offs.forEach((f) => f());
  }, [api]);
  useEffect(() => api?.setGridOption('batchEditing', batch), [api, batch]);
  return (
    <Example title="Editing, validation & undo" controls={
      <>
        <Toggle pressed={batch} onChange={setBatch}>Batch editing</Toggle>
        {batch && <><Btn variant="primary" disabled={!pending} onClick={() => api?.commitPendingEdits()}>Commit {pending || ''}</Btn><Btn disabled={!pending} onClick={() => api?.cancelPendingEdits()}>Discard</Btn></>}
        <Btn onClick={() => api?.undoCellEditing()}>Undo</Btn>
        <Btn onClick={() => api?.redoCellEditing()}>Redo</Btn>
      </>
    } note="Double-click, press Enter or just start typing to edit. Tab moves to the next editable cell. Invalid values keep the editor open with a message. Batch mode marks edits as pending until committed.">
      <p className="hint" role="status">{msg || 'Try a negative quantity to see validation.'}</p>
      <div style={{ height: 320 }}>
        <GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} onReady={setApi} getRowId={({ data }) => data.tradeId} undoRedoCellEditing enableCellChangeFlash
          columnDefs={[
            { field: 'tradeId', width: 110 },
            { field: 'status', editable: true, cellEditor: 'select', cellEditorParams: { values: ['Booked', 'Pending', 'Confirmed', 'Settled', 'Cancelled'] }, width: 130 },
            { field: 'quantity', type: 'numericColumn', editable: true, validator: (v) => (typeof v === 'number' && v > 0 ? null : 'Quantity must be positive') },
            { field: 'price', type: 'numericColumn', editable: true, validator: (v) => (typeof v === 'number' && v > 0 && v < 10_000 ? null : 'Price must be 0–10,000') },
            { field: 'tradeDate', editable: true, cellEditor: 'date', width: 140 },
            { field: 'counterparty', editable: true, width: 150 },
          ]} />
      </div>
    </Example>
  );
}

/* ---------------- pinning & column groups ---------------- */
function PinningExample() {
  const rows = useMemo(() => makeTrades(300, 19), []);
  const cols = useMemo<AnyColDef<Trade>[]>(() => [
    { field: 'tradeId', pinned: 'left', width: 120 },
    { headerName: 'Trade', children: [{ field: 'desk', width: 120 }, { field: 'instrument', width: 140 }, { field: 'currency', width: 115 }, { field: 'side', width: 95 }] },
    { headerName: 'Economics', children: [{ field: 'quantity', type: 'numericColumn', width: 120 }, { field: 'price', type: 'numericColumn', width: 110 }, { colId: 'notional', headerName: 'Notional', formula: '=quantity*price', type: 'numericColumn', width: 140, valueFormatter: (p) => money(p.value) }] },
    { headerName: 'Lifecycle', children: [{ field: 'tradeDate', width: 120 }, { field: 'counterparty', width: 150 }, { field: 'trader', width: 130 }] },
    { field: 'pnl', headerName: 'P&L', type: 'numericColumn', pinned: 'right', width: 120, valueFormatter: (p) => money(p.value) },
  ], []);
  return (
    <Example title="Pinning & column groups" note="Scroll sideways: Trade ID stays left and P&L stays right. Pin any column from its header menu; resize by dragging header edges, or Shift+←/→ on a focused header.">
      <div style={{ height: 360 }}><GridView<Trade> height="100%" rowData={rows} columnDefs={cols} defaultColDef={{ resizable: true, sortable: true }} /></div>
    </Example>
  );
}

/* ---------------- accessibility ---------------- */
function AccessibilityExample() {
  const rows = useMemo(() => makeTrades(100, 20), []);
  const [mode, setMode] = useState('grid');
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  useEffect(() => api?.setViewMode(mode), [api, mode]);
  const keys: Array<[string, string]> = [
    ['Arrow keys', 'Move between cells (↑ from the first row reaches the header)'], ['Enter / F2', 'Edit cell, or expand a group / detail row'],
    ['Space', 'Select the focused row'], ['Shift + ↑/↓', 'Extend row selection or cell range'], ['Ctrl + C / V', 'Copy and paste'],
    ['Ctrl + Z / Y', 'Undo and redo edits'], ['Alt + ↓ on header', 'Open column menu'], ['Shift + ←/→ on header', 'Resize column'],
    ['Alt + Shift + ↑/↓', 'Move the focused row'], ['Escape', 'Cancel edit, drag or menu'],
  ];
  return (
    <Example title="Keyboard & accessibility" controls={<Select label="Density:" value={mode} onChange={(e) => setMode(e.target.value)} options={[{ value: 'grid', label: 'Standard' }, { value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }]} />}
      note="The grid uses role=grid/treegrid with aria-rowcount, aria-colindex, aria-sort, aria-selected and aria-expanded. Focus is tracked with aria-activedescendant so virtualised rows stay accessible. Changes are announced through a live region. Reduced-motion and forced-colours modes are respected.">
      <div className="cols-2">
        <table className="detail-table"><thead><tr><th scope="col">Keys</th><th scope="col">Action</th></tr></thead><tbody>{keys.map(([k, a]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{a}</td></tr>)}</tbody></table>
        <div style={{ height: 340 }}><GridView<Trade> autoSizeStrategy={FIT} height="100%" rowData={rows} onReady={setApi} rowSelection="multiple" columnDefs={[{ field: 'tradeId', width: 120 }, { field: 'desk', width: 110 }, { field: 'quantity', type: 'numericColumn', editable: true }, { field: 'pnl', type: 'numericColumn' }]} /></div>
      </div>
    </Example>
  );
}

/* ---------------- runnable examples (Preview + Code) ---------------- */

const SOURCES = import.meta.glob('../examples/*.js', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
// Loaded on demand: some examples call registerEnterprise() at the top, as real apps do, so importing
// them eagerly would switch Enterprise on for the whole site (and spoil the ?edition=community preview).
const MODULES = import.meta.glob('../examples/*.js') as Record<string, () => Promise<{ default?: ExampleFn }>>;
const sourceOf = (id: string) => SOURCES[`../examples/${id}.js`];
const moduleOf = (id: string): ExampleFn | undefined => {
  const load = MODULES[`../examples/${id}.js`];
  if (!load) return undefined;
  return (el, ctx) => {
    let cleanup: void | (() => void);
    let dead = false;
    void load().then((m) => { if (!dead) cleanup = m.default?.(el, ctx); });
    return () => { dead = true; if (typeof cleanup === 'function') cleanup(); };
  };
};

/** Runs a vanilla example module as-is (used where the preview *is* the code). */
function RunExample({ id, height = 420 }: { id: string; height?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const { tokens } = useTheme();
  const [out, setOut] = useState<string[]>([]);
  useEffect(() => {
    const fn = moduleOf(id);
    const el = document.createElement('div');
    el.style.height = '100%';
    host.current!.replaceChildren(el);
    setOut([]);
    const cleanup = fn?.(el, { theme: tokens, log: (m) => setOut((o) => [...o.slice(-20), m]) });
    return () => cleanup?.();
  }, [id, tokens]);
  return (
    <>
      <div ref={host} style={{ height }} />
      {out.length > 0 && <pre className="playground-log" role="log" aria-label="Example output">{out.join('\n')}</pre>}
    </>
  );
}

function ChartsExample() {
  return (
    <Example title="Integrated charts" note={<>Turn it on with <code>enableChartMenu(grid)</code>, or register <code>IntegratedChartsModule</code> once and set <code>enableCharts: true</code> on any grid. The <b>Code</b> tab has the full example.</>}>
      <ol className="howto-steps" aria-label="How to chart rows">
        <li><b>Tick rows</b> with the checkboxes. Clicking a cell won't clear your ticks.</li>
        <li><b>Right-click</b> any row and choose <b>Chart N selected rows</b>.</li>
        <li><b>Pick a chart type</b>, or <b>Open integrated chart…</b> to change columns, type and style.</li>
      </ol>
      <RunExample id="charts" height={640} />
    </Example>
  );
}

function SpanningExample() {
  return (
    <Example title="Row spanning" note={<>Set <code>enableCellSpan: true</code> and <code>spanRows: true</code> on a column; equal neighbouring values merge into one cell. Pass a function to <code>spanRows</code> for your own rule. Screen readers get <code>aria-rowspan</code>.</>}>
      <RunExample id="spanning" height={380} />
    </Example>
  );
}

function RtlExample() {
  return (
    <Example title="Right-to-left layout" note={<>Set <code>enableRtl: true</code>. Columns start on the right, pinned columns swap sides, and ←/→ follow the reading direction.</>}>
      <RunExample id="rtl" height={300} />
    </Example>
  );
}

function FillHandleExample() {
  return (
    <Example title="Fill handle" note={<>Select cells, then drag the square at the selection's corner. <b>1, 2</b> continues as 3, 4, 5…; hold <kbd>Alt</kbd> to copy. <kbd>Ctrl</kbd>+<kbd>D</kbd> fills down, <kbd>Ctrl</kbd>+<kbd>R</kbd> fills right, and one <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes the whole fill.</>}>
      <RunExample id="fill" height={380} />
    </Example>
  );
}

function ViewportExample() {
  return (
    <Example title="Viewport row model (live data)" note={<>The server holds 50,000 instruments and only sends and ticks the rows on screen. Scroll and watch the server's range follow you.</>}>
      <RunExample id="viewport" height={380} />
    </Example>
  );
}

function ServerTreeExample() {
  return (
    <Example title="Server-side tree data & transactions" note={<>Each folder is loaded from the server when opened. The buttons apply transactions to rows already loaded, without a reload. Open <b>Technology</b> first.</>}>
      <RunExample id="ss-tree" height={400} />
    </Example>
  );
}

function ServerPivotExample() {
  return (
    <Example title="Server-side pivoting" note={<>The server aggregates 20,000 trades and returns pivot result fields; the grid builds the region and currency column groups.</>}>
      <RunExample id="ss-pivot" height={400} />
    </Example>
  );
}

function AiCommandsExample() {
  return (
    <Example title="Ask the grid in plain English" note={<>Uses <code>parseGridCommand</code> and <code>applyGridActions</code> from <code>@aurum-grid/ai</code>. It runs in the browser with built-in rules, so no AI account is needed and no data leaves the page. For a real AI model, see <b>AI agent with your own model</b>.</>}>
      <ol className="howto-steps" aria-label="How to ask the grid">
        <li><b>Type what you want to see</b>, e.g. "only EMEA, sort by pnl desc", or press a prompt.</li>
        <li><b>The grid changes</b>: filters, sorting, grouping and top-N are applied for you.</li>
        <li><b>Read what was done</b> in the log under the grid. <b>Reset</b> clears it.</li>
      </ol>
      <RunExample id="ai-commands" height={520} />
    </Example>
  );
}

function AiAgentExample() {
  return (
    <Example title="AI agent with your own model" note={<>Connect any OpenAI-compatible endpoint with <code>createOpenAIChatAdapter</code>. Keep API keys on your server: point <code>endpoint</code> at your own proxy. The <b>Code</b> tab shows the full set-up, and <a href="#/studio">AI Studio</a> shows an agent building whole reports.</>}>
      <ol className="howto-steps" aria-label="How the agent works">
        <li><b>The model asks</b> for the grid's columns (<code>get_grid_schema</code>).</li>
        <li><b>It proposes a change</b> (<code>set_grid_state</code>), which is checked against a schema before it runs.</li>
        <li><b>Masked columns stay private</b>: their values are never sent to the model.</li>
      </ol>
      <RunExample id="ai-agent" height={460} />
    </Example>
  );
}

function ImportExample() {
  return <ImportStudio />;
}

function LayoutExample() {
  return (
    <Example title="Row numbers, wrapping & pinned rows" note={<>A target row is pinned on top and the total underneath; right-click any row to pin it too. Drag the bottom edge of a row number to make a row taller (double-click to reset). Long notes wrap and their rows grow; section headings span the whole row.</>}>
      <RunExample id="layout" height={460} />
    </Example>
  );
}

function ComponentsExample() {
  return (
    <Example title="Custom components" note={<>The P&L header, its "between" filter, the trade tooltip and the right-hand status panel are your own components, written as simple classes or functions. In React, Vue and Angular wrap them with <code>reactComponent</code> / <code>reactFilter</code> and their Vue and Angular twins.</>}>
      <RunExample id="components" height={440} />
    </Example>
  );
}

function FindNotesExample() {
  return (
    <Example title="Find, notes & toolbar" note={<>The find bar is already searching for “Rossi”: press <kbd>Enter</kbd> or <kbd>F3</kbd> for the next match. Right-click a cell to add a note (the one on T-100003's P&L has a corner mark). Double-click a header to rename it; <kbd>Ctrl</kbd>+<kbd>Space</kbd> selects a column.</>}>
      <RunExample id="find-notes" height={460} />
    </Example>
  );
}

function GroupTotalsExample() {
  return (
    <Example title="Subtotals & group layouts" note={<>One group column per level, months worked out from the trade date, a subtotal under every open group and a grand total at the bottom. Double-click a group's P&L to change the total (it is spread over the trades); drag a trade by its handle into another month.</>}>
      <RunExample id="group-totals" height={480} />
    </Example>
  );
}

function LanguagesExample() {
  return (
    <Example title="Languages & theme objects" note={<>Pick a language, then open a column menu, a filter, the status bar or the pager. <b>Brand theme</b> switches to <code>themeLight.withParams({'{'} accentColor, headerBackgroundColor, spacing {'}'})</code>.</>}>
      <RunExample id="languages" height={460} />
    </Example>
  );
}

function ExplainExample() {
  return (
    <Example title="Explain this number" note={<>Right-click any subtotal, grand total, pivot cell or formula and choose <b>Explain this number</b>: the rows that went in, largest first, with a check that they add up. Click a row in the panel to go to it.</>}>
      <RunExample id="explain" height={480} />
    </Example>
  );
}

function CompareExample() {
  return (
    <Example title="Compare with a snapshot" note={<>Reconcile today's rows with yesterday's file: changed cells are amber (hover for the old value), new rows green, removed rows struck through at the bottom, and the status bar counts the changes. <code>grid.getComparisonCsv()</code> gives the differences as a file.</>}>
      <RunExample id="compare" height={480} />
    </Example>
  );
}

function SmartDataExample() {
  return (
    <Example title="Colour rules, column insights & data check" note={<>Open any column's menu: <b>Column insights</b> shows blanks, repeats, spread and top values (click one to filter); <b>Colour rules…</b> adds highlights, data bars, colour scales or icons with no code. Right-click → <b>Check data</b> finds blanks, duplicate ids, wrong types and stray spaces.</>}>
      <RunExample id="smart-data" height={480} />
    </Example>
  );
}

const FEATURES: Array<{ id: string; label: string; C: () => JSX.Element; group: string }> = [
  { id: 'ai-commands', label: 'Ask the grid (AI)', C: AiCommandsExample, group: 'AI & integrations' },
  { id: 'ai-agent', label: 'AI agent with your own model', C: AiAgentExample, group: 'AI & integrations' },
  { id: 'mcp', label: 'MCP server for AI assistants', C: McpGuide, group: 'AI & integrations' },
  { id: 'import', label: 'Import & export studio', C: ImportExample, group: 'Data' },
  { id: 'exports', label: 'Exports', C: ExportExample, group: 'Data' },
  { id: 'infinite', label: 'Infinite scrolling', C: InfiniteExample, group: 'Data' },
  { id: 'tree', label: 'Tree data', C: TreeExample, group: 'Data' },
  { id: 'ss-tree', label: 'Server-side tree & transactions', C: ServerTreeExample, group: 'Data' },
  { id: 'viewport', label: 'Viewport row model', C: ViewportExample, group: 'Data' },
  { id: 'grouping', label: 'Grouping & aggregation', C: GroupingExample, group: 'Analysis' },
  { id: 'pivot', label: 'Pivoting', C: PivotExample, group: 'Analysis' },
  { id: 'ss-pivot', label: 'Server-side pivoting', C: ServerPivotExample, group: 'Analysis' },
  { id: 'charts', label: 'Integrated charts', C: ChartsExample, group: 'Analysis' },
  { id: 'formulas', label: 'Formulas & calculated columns', C: FormulaExample, group: 'Analysis' },
  { id: 'group-totals', label: 'Subtotals & group layouts', C: GroupTotalsExample, group: 'Analysis' },
  { id: 'explain', label: 'Explain this number', C: ExplainExample, group: 'Analysis' },
  { id: 'compare', label: 'Compare with a snapshot', C: CompareExample, group: 'Analysis' },
  { id: 'smart-data', label: 'Colour rules, insights & data check', C: SmartDataExample, group: 'Analysis' },
  { id: 'filtering', label: 'Filtering', C: FilteringExample, group: 'Analysis' },
  { id: 'views', label: 'Managing views', C: SavedViewsExample, group: 'Interaction' },
  { id: 'selection', label: 'Selection & clipboard', C: SelectionExample, group: 'Interaction' },
  { id: 'editing', label: 'Editing & undo', C: EditingExample, group: 'Interaction' },
  { id: 'fill', label: 'Fill handle', C: FillHandleExample, group: 'Interaction' },
  { id: 'drag', label: 'Row dragging', C: RowDragExample, group: 'Interaction' },
  { id: 'find-notes', label: 'Find, notes & toolbar', C: FindNotesExample, group: 'Interaction' },
  { id: 'components', label: 'Custom components', C: ComponentsExample, group: 'Interaction' },
  { id: 'master', label: 'Master / detail', C: MasterDetailExample, group: 'Layout' },
  { id: 'pinning', label: 'Pinning & column groups', C: PinningExample, group: 'Layout' },
  { id: 'spanning', label: 'Row spanning', C: SpanningExample, group: 'Layout' },
  { id: 'layout', label: 'Row numbers, wrapping & pinned rows', C: LayoutExample, group: 'Layout' },
  { id: 'languages', label: 'Languages & theme objects', C: LanguagesExample, group: 'Layout' },
  { id: 'rtl', label: 'Right-to-left', C: RtlExample, group: 'Layout' },
  { id: 'a11y', label: 'Keyboard & accessibility', C: AccessibilityExample, group: 'Layout' },
];
const GROUPS = [...new Set(FEATURES.map((f) => f.group))];

/** "Add it to your app": numbered steps with code, plus what to try in the preview. */
function FeatureGuidePanel({ id, label, onShowCode }: { id: string; label: string; onShowCode?: () => void }) {
  const g = FEATURE_GUIDES[id];
  if (!g) return null;
  return (
    <Panel
      id="feature-guide"
      title={`How to add it to your app: ${label}`}
      actions={onShowCode && <Btn onClick={onShowCode}>Open the full example code</Btn>}
    >
      <div className="guide">
        <p className="guide-summary">
          <span className={`edition-badge${g.edition === 'community' ? ' is-free' : ''}`}>{g.edition === 'community' ? '@aurum-grid/core' : '@aurum-grid/enterprise'}</span>
          <span>{g.summary}</span>
        </p>
        {g.editionNote && <p className="hint guide-note">{g.editionNote}</p>}
        <div className={FEATURE_CLIPS.has(id) ? 'guide-layout has-clip' : 'guide-layout'}>
        {FEATURE_CLIPS.has(id) && (
          <figure className="guide-clip">
            <video key={id} src={clipUrl(id).src} poster={clipUrl(id).poster} muted loop playsInline controls preload="none"
              aria-label={`Short demo: ${label} (no sound)`} data-testid="feature-clip" />
            <figcaption>Watch it in 10 seconds. No sound; the steps describe everything shown.</figcaption>
          </figure>
        )}
        <ol className="guide-steps">
          {g.steps.map((st, i) => (
            <li key={i} className="guide-step">
              <span className="guide-num" aria-hidden="true">{i + 1}</span>
              <div className="guide-step-body">
                <h3>{st.title}</h3>
                <p>{st.body}</p>
                {st.code && <CodeBlock code={st.code} label={`Step ${i + 1} code: ${st.title}`} />}
              </div>
            </li>
          ))}
        </ol>
        </div>
        <div className="guide-try">
          <h3>Try it in the preview</h3>
          <ul>{g.tryIt.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      </div>
    </Panel>
  );
}

const INSTALL = `# The grid (free, MIT)
npm install @aurum-grid/core

# Advanced features (also free, MIT): add the packages you use
npm install @aurum-grid/enterprise @aurum-grid/charts
# or everything at once
npm install aurum-grid`;

function readHash() {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  return { f: q.get('f'), tab: q.get('tab') === 'code' ? 'code' as const : 'preview' as const };
}

export default function FeaturesPage() {
  const init = readHash();
  const [active, setActive] = useState(FEATURES.some((f) => f.id === init.f) ? init.f! : 'import');
  const [tab, setTab] = useState<'preview' | 'code'>(init.tab);
  const F = FEATURES.find((f) => f.id === active)!;
  const source = sourceOf(active);
  useEffect(() => {
    const on = () => {
      const h = readHash();
      if (h.f && FEATURES.some((x) => x.id === h.f)) setActive(h.f);
      setTab(h.tab);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (id: string, t: 'preview' | 'code') => {
    setActive(id);
    setTab(t);
    history.replaceState(null, '', `#/features?f=${id}${t === 'code' ? '&tab=code' : ''}`);
  };
  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = tab === 'preview' ? 'code' : 'preview';
      go(active, next);
      requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
    }
  };
  return (
    <div className="stack">
      <PageHeader title="Feature catalog">Runnable examples. Switch to <strong>Code</strong> to read, edit and run the same feature in plain JavaScript, then copy it into your app. Examples marked <span className="edition-badge is-small">Ent</span> need <a href="#/get-started"><code>@aurum-grid/enterprise</code></a>; the rest run on <code>@aurum-grid/core</code>. Both are free (MIT).</PageHeader>
      <div className="cols-side-main">
        <nav className="feature-nav" aria-label="Features">
          {GROUPS.map((g) => (
            <div key={g} className="feature-group">
              <p className="feature-group-label">{g}</p>
              {FEATURES.filter((f) => f.group === g).map((f) => (
                <button key={f.id} type="button" aria-current={f.id === active} onClick={() => go(f.id, tab)}>
                  {f.label}{ENTERPRISE_EXAMPLES.has(f.id) && <span className="edition-badge is-small" title="Needs @aurum-grid/enterprise (free, MIT)"><span aria-hidden="true">Ent</span><span className="vh"> (Enterprise)</span></span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="stack" style={{ minWidth: 0 }}>
          <div className="tabs" role="tablist" aria-label={`${F.label} views`} onKeyDown={onTabKey}>
            <button id="tab-preview" role="tab" type="button" aria-selected={tab === 'preview'} aria-controls="feature-panel" tabIndex={tab === 'preview' ? 0 : -1} onClick={() => go(active, 'preview')}>Preview</button>
            <button id="tab-code" role="tab" type="button" aria-selected={tab === 'code'} aria-controls="feature-panel" tabIndex={tab === 'code' ? 0 : -1} onClick={() => go(active, 'code')} data-testid="tab-code">Code</button>
          </div>
          <div id="feature-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} key={`${F.id}-${tab}`}>
            {tab === 'preview' ? (
              <div className="stack">
                <F.C />
                <FeatureGuidePanel id={F.id} label={F.label} onShowCode={() => go(active, 'code')} />
              </div>
            ) : (
              <div className="stack">
                <Panel title={`${F.label} — JavaScript`}>
                  {source ? <Playground source={source} fileName={`${F.id}.js`} fallback={moduleOf(F.id)} /> : <p className="hint">No code sample for this feature yet.</p>}
                </Panel>
                <div className="cols-2">
                  <Panel title="Install"><CodeBlock code={INSTALL} label="Install commands" /></Panel>
                  <Panel title="Using React, Angular, Vue or a web component?"><FrameworkTabs /></Panel>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
