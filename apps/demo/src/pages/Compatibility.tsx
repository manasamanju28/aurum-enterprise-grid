import { useMemo, useState } from 'react';
import { migrateSource, buildMigrationPrompt, reportFromPackageJson } from '@aurum-grid/migrate';
import { PageHeader, Panel, GridView, Select } from '../components';
import { CodeBlock } from '../playground';
import { makeTrades, type Trade } from '../data';

const PKG_SAMPLE = `{
  "name": "my-app",
  "scripts": { "build": "vite build", "test": "vitest run", "typecheck": "tsc --noEmit", "lint": "eslint ." },
  "dependencies": {
    "react": "^19.0.0",
    "ag-grid-community": "^34.0.0",
    "ag-grid-enterprise": "^34.0.0",
    "ag-grid-react": "^34.0.0"
  }
}`;

/** Builds the one-prompt migration text from a pasted package.json (same code as `npx @aurum-grid/migrate --prompt`). */
function promptFor(json: string, pm: string): { prompt: string; error?: string } {
  let pkg: Record<string, unknown> = {};
  let error: string | undefined;
  try { pkg = JSON.parse(json || '{}'); } catch { error = 'That isn\u2019t valid JSON yet; showing the prompt for an empty package.json.'; }
  const info = reportFromPackageJson(pkg);
  return { prompt: buildMigrationPrompt({ ...info, files: [], wrote: false }, pm), error };
}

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
  { area: 'Row models', feature: 'Server-side', level: 'yes', note: 'Same request contract: grouping, sorting, filtering, aggregation, tree data (isServerSideGroup), pivoting (pivotResultFields), refreshServerSide, applyServerSideTransaction(Async). Grand total row from success({ grandTotalData })' },
  { area: 'Row models', feature: 'Viewport', level: 'yes', note: "rowModelType: 'viewport' with viewportDatasource { init, setViewportRange, destroy }" },
  { area: 'API', feature: 'Grid API, events, column and row node methods', level: 'yes', note: 'Same names: api.setGridOption, getRowNode, node.setSelected, node.setDataValue, node.setData, node.setRowHeight, applyTransaction, addEventListener…' },
  { area: 'Data', feature: 'Row grouping and aggregation', level: 'yes', note: "rowGroup, aggFunc, groupDefaultExpanded, groupTotalRow ('bottom' subtotals), grandTotalRow, groupDisplayType ('singleColumn' | 'multipleColumns' | 'groupRows'), groupHideOpenParents" },
  { area: 'Data', feature: 'Date grouping and pivoting', level: 'yes', note: "colDef.groupHierarchy (['year', 'month'] …), as in AG Grid; our colDef.groupInterval is a shorter way to say the same" },
  { area: 'Data', feature: 'Aggregation editing', level: 'yes', note: 'colDef.groupRowEditable and groupRowValueSetter: a new sum is spread over the rows in proportion; other functions set every row' },
  { area: 'Data', feature: 'Row dragging with groups and tree data', level: 'yes', note: 'rowDragManaged with grouping and tree data (treeDataParentIdField / treeDataChildrenField; getDataPath with our setDataPath option); rowDragRegroup changes the grouped values' },
  { area: 'Data', feature: 'Pivoting', level: 'yes', note: 'pivotMode, pivot columns, pivotResultFields (server-side), getPivotResultColumns, pivot charts' },
  { area: 'Data', feature: 'Tree data', level: 'yes', note: 'treeData with getDataPath, treeDataParentIdField or treeDataChildrenField' },
  { area: 'Data', feature: 'Master / detail', level: 'yes', note: 'masterDetail, detailRowHeight' },
  { area: 'Data', feature: 'Formulas', level: 'yes', note: 'Cell formulas (=price*qty, =SUM(D1:D20)), formulaDataSource, formulaFuncs for your own functions, refreshFormulas; a formula editor with suggestions and a live result' },
  { area: 'Data', feature: 'Calculated columns', level: 'yes', note: 'enableCalculatedColumns: Add / edit / remove from the column menu, or api.addCalculatedColumn({ headerName, formula })' },
  { area: 'Filtering', feature: 'Text, number, date, set and multi filters; quick filter', level: 'yes', note: "filter: 'text' | 'number' | 'date' | 'set' | 'multi' (the converter renames agTextColumnFilter and friends); custom filter components (IFilter)" },
  { area: 'Filtering', feature: 'Date ranges in the date filter', level: 'yes', note: "Today, Last 7 days, This quarter… worked out each time; filterParams.dateRanges picks them or adds your own" },
  { area: 'Sorting', feature: 'Multi-sort, comparators, absolute sort, BigInt', level: 'yes', note: 'colDef.sortAbsolute (our option name); BigInt values sort, aggregate, edit and export without losing precision' },
  { area: 'Editing', feature: 'Cell and row editing, undo / redo, validation', level: 'yes', note: 'Plus batch editing and four-eyes approval' },
  { area: 'Editing', feature: 'Clipboard: copy, paste, paste into a range', level: 'yes', note: 'Excel / Sheets format (multi-line cells round-trip); processCellForClipboard, processCellFromClipboard, suppressClipboardPaste' },
  { area: 'Editing', feature: 'Fill handle', level: 'yes', note: "enableFillHandle or cellSelection: { handle: { mode: 'fill' } }; series fill, Alt to copy, Ctrl+D / Ctrl+R" },
  { area: 'Editing', feature: 'Column header edit', level: 'yes', note: 'colDef.editableHeader: double-click a header (or the column menu) to rename it' },
  { area: 'Selection', feature: 'Row, checkbox, range and column selection', level: 'yes', note: 'Range selection is in @aurum-grid/enterprise; columnSelection: Ctrl+Space, Alt+click a header, Ctrl+C copies the columns' },
  { area: 'Layout', feature: 'Column groups, pinning, resizing, moving', level: 'yes', note: '' },
  { area: 'Layout', feature: 'Pinned top / bottom rows; row pinning', level: 'yes', note: 'pinnedTopRowData, pinnedBottomRowData, getPinnedTopRow…; enableRowPinning adds Pin / Unpin to the context menu. Pinned rows are read-only in the grid (node.setDataValue works)' },
  { area: 'Layout', feature: 'Row numbers and row resizing', level: 'yes', note: 'rowNumbers (with enableRowResizer), node.setRowHeight, resetRowHeights' },
  { area: 'Layout', feature: 'wrapText, autoHeight, wrapHeaderText, autoHeaderHeight', level: 'yes', note: 'Measured heights; rows lay out again when content changes' },
  { area: 'Layout', feature: 'colSpan, row spanning, full-width rows', level: 'yes', note: 'colDef.colSpan; enableCellSpan + spanRows; isFullWidthRow + fullWidthCellRenderer' },
  { area: 'Layout', feature: 'Right-to-left', level: 'yes', note: 'enableRtl' },
  { area: 'UI', feature: 'Custom components', level: 'yes', note: 'headerComponent, filter (IFilter), floatingFilterComponent, tooltipComponent, loading / no-rows overlays, status panels, tool panels, cellRendererSelector — class (init / getGui / refresh / destroy) or function; React, Vue and Angular wrappers' },
  { area: 'UI', feature: 'Side bar, tool panels, context menu', level: 'yes', note: 'In @aurum-grid/enterprise; sideBar.toolPanels takes your own panels too' },
  { area: 'UI', feature: 'Status bar', level: 'yes', note: 'statusBar: { statusPanels: [...] } with agTotalRowCountComponent, agFilteredRowCountComponent, agTotalAndFilteredRowCountComponent, agSelectedRowCountComponent, agAggregationComponent or your own' },
  { area: 'UI', feature: 'Find', level: 'yes', note: 'findSearchValue, api.findNext() / findPrevious() / findGoTo() / findGetTotalMatches() / findGetActiveMatch(); optional find bar (findBar, Ctrl+F, F3)' },
  { area: 'UI', feature: 'Quick access toolbar, cell notes', level: 'yes', note: 'quickAccessToolbar (built-in or your own actions); cellNotes with a corner mark, hover to read, saved in grid state' },
  { area: 'UI', feature: 'Localisation', level: 'yes', note: "localeText and getLocaleText for every built-in string; keys are our own (LOCALE_EN), with German, French and Spanish packs" },
  { area: 'Columns', feature: 'Automatic column generation', level: 'yes', note: 'No columnDefs: columns and filters are inferred from the rowData (autoGenerateColumnDefs: false turns it off)' },
  { area: 'Export', feature: 'CSV and Excel', level: 'yes', note: 'exportDataAsCsv; exportDataAsExcel (enterprise) with excelStyles, merges, outlines, tables, several sheets, and images (addImageToCell, header / footer pictures)' },
  { area: 'Export', feature: 'PDF', level: 'yes', note: 'getDataAsPdf / exportDataAsPdf (enterprise): your own TrueType fonts in any script, right-to-left, images in cells, headers and footers, watermarks. Limits: docs/ag-parity-limits.md' },
  { area: 'Charts', feature: 'Integrated charts', level: 'yes', note: 'createRangeChart, createPivotChart, createCrossFilterChart, combination charts (seriesChartTypes), chart themes and chartThemeOverrides, highlighted chart ranges, getChartModels / restoreChart' },
  { area: 'Charts', feature: 'Sparklines', level: 'yes', note: "cellRenderer: 'agSparklineCellRenderer' with sparklineOptions (line, area, bar), or sparklineRenderer()" },
  { area: 'Theming', feature: 'Themes and the theming API', level: 'yes', note: 'withParams, withPart / withoutPart, createPart, colour schemes (colorSchemeDark, colorSchemeDarkBlue, colorSchemeVariable…), icon sets and iconOverrides. themeQuartz / themeAlpine / themeBalham are our own looks, not pixel copies' },
];
const LEVEL: Record<Level, string> = { yes: 'Supported', partial: 'Different API or partial', no: 'Not yet' };

export default function CompatibilityPage() {
  const [source, setSource] = useState(AG_SAMPLE);
  const result = useMemo(() => migrateSource(source), [source]);
  const [pkgJson, setPkgJson] = useState(PKG_SAMPLE);
  const [pm, setPm] = useState('npm');
  const migration = useMemo(() => promptFor(pkgJson, pm), [pkgJson, pm]);
  const rows = useMemo(() => makeTrades(300, 4), []);
  const counts = MATRIX.reduce((a, m) => ({ ...a, [m.level]: (a[m.level] ?? 0) + 1 }), {} as Record<Level, number>);
  return (
    <div className="stack">
      <PageHeader title="AG Grid compatibility">
        What carries over from AG Grid: every AG Grid 36.3 grid option, column property, API method and event has a match. The converter
        below is the same code as <code>npx @aurum-grid/migrate</code>, running in your browser.
      </PageHeader>
      <p className="hint">AG Grid is a trademark of AG Grid Ltd. Aurum Grid is an independent product and is not affiliated with, endorsed by or sponsored by AG Grid Ltd. Compatibility means Aurum Grid accepts the same option names and data shapes; it shares no code with AG Grid.</p>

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

      <Panel id="compat-prompt" title="Migrate a whole project with one prompt"
        description="For teams using an AI coding assistant (Claude Code, Cursor, Copilot and similar). Run the command in your project, then give the assistant the prompt it writes.">
        <CodeBlock code={'npx @aurum-grid/migrate --write --prompt'} label="Run in your project" />
        <p className="hint">This rewrites what can be rewritten safely, then writes <code>AURUM_MIGRATION_PROMPT.md</code> listing the packages to swap, every line left for a person or assistant to finish (file and line), and the checks to run. Our MCP server offers the same as the <code>ag_grid_migration_prompt</code> tool. Prefer to see it first? Paste your <code>package.json</code> below.</p>
        <div className="cols-2 compat-code" style={{ marginTop: 12 }}>
          <div>
            <label htmlFor="compat-pkg" className="ctl-label">Your package.json (editable, stays in your browser)</label>
            <textarea id="compat-pkg" className="control compat-src" spellCheck={false} value={pkgJson} onChange={(e) => setPkgJson(e.target.value)} data-testid="compat-pkg" />
            <Select label="Package manager" value={pm} onChange={(e) => setPm(e.target.value)} options={[{ value: 'npm', label: 'npm' }, { value: 'pnpm', label: 'pnpm' }, { value: 'yarn', label: 'yarn' }]} />
            {migration.error && <p className="hint" role="status">{migration.error}</p>}
          </div>
          <div>
            <span className="ctl-label">Prompt for your assistant</span>
            <CodeBlock code={migration.prompt} label="Migration prompt" plain />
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
