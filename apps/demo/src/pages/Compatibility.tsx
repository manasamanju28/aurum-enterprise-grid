import { useMemo, useState } from 'react';
import { migrateSource } from '@aurum-grid/migrate';
import { PageHeader, Panel, GridView } from '../components';
import { CodeBlock } from '../playground';
import { makeTrades, type Trade } from '../data';

const AG_SAMPLE = `import { AgGridReact } from 'ag-grid-react';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
import { LicenseManager } from 'ag-grid-enterprise';

LicenseManager.setLicenseKey(process.env.GRID_KEY);

const columnDefs = [
  { field: 'desk', rowGroup: true, hide: true },
  { field: 'trader', filter: 'agSetColumnFilter' },
  { field: 'pnl', aggFunc: 'sum', type: 'numericColumn' },
  { field: 'notional', aggFunc: 'sum', type: 'numericColumn' },
];

export function Trades({ rows }) {
  const onReady = (params) => params.columnApi.autoSizeAllColumns();
  return (
    <div className="ag-theme-quartz" style={{ height: 500 }}>
      <AgGridReact rowData={rows} columnDefs={columnDefs}
        groupDefaultExpanded={1} onGridReady={onReady} />
    </div>
  );
}`;

type Level = 'yes' | 'partial' | 'no';
const MATRIX: Array<{ area: string; feature: string; level: Level; note: string }> = [
  { area: 'Row models', feature: 'Client-side', level: 'yes', note: 'rowData, applyTransaction, getRowId' },
  { area: 'Row models', feature: 'Infinite', level: 'yes', note: 'datasource.getRows({ startRow, endRow, successCallback })' },
  { area: 'Row models', feature: 'Server-side', level: 'partial', note: 'Grouping, sorting, filtering, aggregation and refreshServerSide on the same request contract. Not yet: server-side pivoting, tree data, applyServerSideTransaction' },
  { area: 'Row models', feature: 'Viewport', level: 'no', note: 'On the roadmap' },
  { area: 'Data', feature: 'Row grouping and aggregation', level: 'yes', note: 'rowGroup, aggFunc, groupDefaultExpanded, groupIncludeTotalFooter' },
  { area: 'Data', feature: 'Pivoting', level: 'partial', note: 'Client-side pivot through api.setPivotMode(on, config) rather than the pivotMode option' },
  { area: 'Data', feature: 'Tree data', level: 'yes', note: 'treeData + getDataPath' },
  { area: 'Data', feature: 'Master / detail', level: 'yes', note: 'masterDetail, detailRowHeight' },
  { area: 'Filtering', feature: 'Text, number, date and set filters; quick filter', level: 'yes', note: "filter: 'text' | 'number' | 'date' | 'set' (the converter renames agTextColumnFilter and friends). Multi filters are not supported" },
  { area: 'Editing', feature: 'Cell and row editing, undo / redo, validation', level: 'yes', note: 'Plus batch editing and four-eyes approval' },
  { area: 'Editing', feature: 'Fill handle', level: 'no', note: 'On the roadmap' },
  { area: 'Selection', feature: 'Row selection, checkbox selection, range selection', level: 'yes', note: 'Range selection is in @aurum-grid/enterprise' },
  { area: 'Layout', feature: 'Column groups, pinning, resizing, moving', level: 'yes', note: '' },
  { area: 'Layout', feature: 'Pinned top / bottom rows', level: 'partial', note: 'A grand total row only' },
  { area: 'Layout', feature: 'Row spanning; right-to-left', level: 'no', note: 'On the roadmap' },
  { area: 'UI', feature: 'Side bar, tool panels, context menu', level: 'yes', note: 'In @aurum-grid/enterprise' },
  { area: 'UI', feature: 'Status bar', level: 'partial', note: 'statusBar: true with built-in panels, not the component list' },
  { area: 'Export', feature: 'CSV and Excel', level: 'yes', note: 'exportDataAsCsv, exportDataAsExcel (enterprise)' },
  { area: 'Export', feature: 'PDF', level: 'partial', note: 'Print / save as PDF through the browser' },
  { area: 'Charts', feature: 'Integrated charts', level: 'partial', note: 'createGridChart(grid, el, options) in @aurum-grid/charts rather than enableCharts / createRangeChart' },
  { area: 'Charts', feature: 'Sparklines', level: 'partial', note: "cellRenderer: sparklineRenderer() rather than 'agSparklineCellRenderer'" },
  { area: 'Theming', feature: 'Themes', level: 'partial', note: "Named themes (theme: 'light' | 'dark' | …) and CSS variables; not the themeQuartz API objects" },
];
const LEVEL: Record<Level, string> = { yes: 'Supported', partial: 'Different API or partial', no: 'Not yet' };

export default function CompatibilityPage() {
  const [source, setSource] = useState(AG_SAMPLE);
  const result = useMemo(() => migrateSource(source), [source]);
  const rows = useMemo(() => makeTrades(300, 4), []);
  const counts = MATRIX.reduce((a, m) => ({ ...a, [m.level]: (a[m.level] ?? 0) + 1 }), {} as Record<Level, number>);
  return (
    <div className="stack">
      <PageHeader title="AG Grid compatibility">
        What carries over from AG Grid, what has a different API, and what isn&rsquo;t built yet. The converter
        below is the same code as <code>npx @aurum-grid/migrate</code>, running in your browser.
      </PageHeader>

      <Panel id="compat-convert" title="Same code, side by side"
        description="Paste AG Grid code on the left. Changed lines are listed under the result, and anything the converter won't guess is flagged.">
        <div className="cols-2 compat-code">
          <div>
            <label htmlFor="compat-src" className="ctl-label">AG Grid (editable)</label>
            <textarea id="compat-src" className="control compat-src" spellCheck={false} value={source} onChange={(e) => setSource(e.target.value)} data-testid="compat-src" />
          </div>
          <div>
            <span className="ctl-label" id="compat-out-label">Aurum Grid</span>
            <CodeBlock code={result.code} label="Converted code" />
          </div>
        </div>
        <div className="cols-2" style={{ marginTop: 12 }}>
          <div>
            <h3 className="compat-h">{result.changes.length} line{result.changes.length === 1 ? '' : 's'} changed</h3>
            <ul className="compat-list" data-testid="compat-changes">
              {result.changes.map((c) => <li key={`${c.line}-${c.after}`}><span className="compat-line">Line {c.line}</span><code>{c.after}</code></li>)}
            </ul>
          </div>
          <div>
            <h3 className="compat-h">{result.warnings.length} to check by hand</h3>
            <ul className="compat-list" data-testid="compat-warnings">
              {result.warnings.map((w) => <li key={`${w.line}-${w.message}`}><span className="compat-line">Line {w.line}</span>{w.message}</li>)}
            </ul>
          </div>
        </div>
      </Panel>

      <Panel id="compat-live" flush title="The same column definitions, running in Aurum Grid"
        description="desk grouped and hidden, P&L and notional summed, the first level open — the options from the sample above, unchanged.">
        <GridView<Trade> height={360} ariaLabel="Converted sample" rowData={rows} persistLayout={false} groupDefaultExpanded={1} autoSizeStrategy={{ type: 'fitGridWidth' }}
          columnDefs={[
            { field: 'desk', rowGroup: true, hide: true },
            { field: 'trader', filter: 'set' },
            { field: 'pnl', aggFunc: 'sum', type: 'numericColumn' },
            { field: 'notional', aggFunc: 'sum', type: 'numericColumn' },
          ]} />
      </Panel>

      <Panel id="compat-matrix" title="Feature by feature"
        count={`${counts.yes ?? 0} supported · ${counts.partial ?? 0} different · ${counts.no ?? 0} not yet`}
        description="Checked against the code in this release. Where an AG Grid option has a different name or shape here, the note says what to use.">
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="control-table" data-testid="compat-matrix">
            <thead><tr><th scope="col">Area</th><th scope="col">AG Grid feature</th><th scope="col">Aurum Grid</th><th scope="col">Notes</th></tr></thead>
            <tbody>
              {MATRIX.map((m) => (
                <tr key={m.feature}>
                  <td>{m.area}</td>
                  <td>{m.feature}</td>
                  <td className={m.level === 'yes' ? 'tag-ok' : m.level === 'partial' ? 'tag-note' : 'tag-no'}>{LEVEL[m.level]}</td>
                  <td>{m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
