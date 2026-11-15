/**
 * Source-to-source migration from AG Grid to Aurum Grid.
 * Conservative: rewrites imports and well-known identifiers, and reports
 * anything that needs a human look instead of guessing.
 */

export interface MigrationChange {
  line: number;
  rule: string;
  before: string;
  after: string;
}

export interface MigrationWarning {
  line: number;
  message: string;
}

export interface MigrationResult {
  code: string;
  changes: MigrationChange[];
  warnings: MigrationWarning[];
  changed: boolean;
}

const IMPORT_MAP: Array<[RegExp, string]> = [
  [/(['"])ag-grid-community\/styles\/ag-grid\.css\1/g, `$1@aurum-grid/core/styles.css$1`],
  [/(['"])ag-grid-community\/styles\/ag-theme-[\w-]+\.css\1/g, `$1@aurum-grid/core/styles.css$1`],
  [/(['"])@ag-grid-community\/(core|client-side-row-model|all-modules)\1/g, `$1@aurum-grid/core$1`],
  [/(['"])@ag-grid-enterprise\/[\w-]+\1/g, `$1@aurum-grid/enterprise$1`],
  [/(['"])ag-grid-community\1/g, `$1@aurum-grid/core$1`],
  [/(['"])ag-grid-enterprise\1/g, `$1@aurum-grid/enterprise$1`],
  [/(['"])ag-grid-react\1/g, `$1@aurum-grid/react$1`],
  [/(['"])ag-grid-vue3\1/g, `$1@aurum-grid/vue$1`],
  [/(['"])ag-grid-angular\1/g, `$1@aurum-grid/angular$1`],
  [/(['"])ag-charts-(community|enterprise)\1/g, `$1@aurum-grid/charts$1`],
];

const IDENT_MAP: Array<[RegExp, string, string]> = [
  [/\bAgGridReact\b/g, 'AurumGrid', 'react-component'],
  [/\bAgGridVue\b/g, 'AurumGrid', 'vue-component'],
  [/\bAgGridAngular\b/g, 'AurumGridAngular', 'angular-component'],
  [/<(\/?)ag-grid-angular\b/g, '<$1aurum-grid-angular', 'angular-template'],
  [/\bGridOptions\b/g, 'GridOptions', 'types'],
  [/\bnew\s+Grid\s*\(/g, 'createGrid(', 'new-grid'],
  [/\bgridOptions\.api\b/g, 'gridApi', 'grid-options-api'],
  [/\bgridOptions\.columnApi\b/g, 'gridApi', 'column-api'],
  // event params: params.columnApi.x() → params.api.x() (Aurum Grid events carry one api)
  [/\b(params|event|e|p)\.columnApi\.(?=\w)/g, '$1.api.', 'column-api'],
  [/\bcolumnApi\.(getColumnState|applyColumnState|setColumnVisible|setColumnsVisible|autoSizeAllColumns|autoSizeColumns|getAllDisplayedColumns)\b/g, 'gridApi.$1', 'column-api'],
  [/\bsetColumnVisible\(\s*([^,]+),/g, 'setColumnsVisible([$1],', 'set-column-visible'],
  [/\bsetQuickFilter\(/g, 'setQuickFilter(', 'quick-filter'],
  [/\bag-theme-(alpine|quartz|balham|material)(-dark)?\b/g, 'aurum-grid-host', 'theme-class'],
  [/(['"])agTextColumnFilter\1/g, '$1text$1', 'filter-name'],
  [/(['"])agNumberColumnFilter\1/g, '$1number$1', 'filter-name'],
  [/(['"])agDateColumnFilter\1/g, '$1date$1', 'filter-name'],
  [/(['"])agSetColumnFilter\1/g, '$1set$1', 'filter-name'],
  [/(['"])agMultiColumnFilter\1/g, '$1multi$1', 'filter-name'],
];

const WARN_PATTERNS: Array<[RegExp, string]> = [
  [/<ag-grid-angular\b/, 'Angular: <aurum-grid-angular> has inputs for columnDefs, rowData, defaultColDef, rowSelection, getRowId, theme, pagination, paginationPageSize, quickFilterText, autoSizeStrategy and height; move any other [option] bindings into [gridOptions]. (gridReady) emits the grid API itself, so use $event instead of $event.api.'],
  [/\bModuleRegistry\.register(Modules)?\s*\(\s*\[?\s*(AllCommunityModule|ClientSideRowModelModule)/, 'Community modules are built in to @aurum-grid/core — this registration can be removed.'],
  [/(['"])ag-grid-enterprise\1|\bAllEnterpriseModule\b/, 'Enterprise features need registerEnterprise() from @aurum-grid/enterprise, called once at start-up (it replaces ModuleRegistry.registerModules([AllEnterpriseModule])).'],
  [/\bfilterParams\s*:\s*\{[^}]*\bfilters\s*:/, "Multi filter: Aurum Grid's 'multi' shows its parts together (built-in parts: 'text', 'number', 'date', 'set'); a custom part has to be its own column filter."],
  [/\bframeworkComponents\b/, "Use `components` and the adapter's reactCellRenderer()/vueCellRenderer() wrappers."],
  [/\bcellRendererFramework\b/, 'Wrap the component with reactCellRenderer(Component) and pass it as cellRenderer.'],
  [/\benableCharts\b|\bcreateRangeChart\b/, 'Use @aurum-grid/charts createGridChart(grid, el, {...}) for integrated charts.'],
  [/\bthemeQuartz\b|\bthemeAlpine\b|\bthemeBalham\b/, "themeQuartz / themeAlpine / themeBalham are exported by @aurum-grid/core as our nearest built-in looks (not pixel copies); .withParams() takes AG Grid's common parameter names (accentColor, backgroundColor, headerBackgroundColor, spacing…). Check the result and adjust."],
  [/\blocaleText\b|\bgetLocaleText\b/, 'localeText / getLocaleText work, but the keys are Aurum Grid\'s own (see LOCALE_EN in @aurum-grid/core); AG Grid locale objects need their keys mapped. German, French and Spanish packs are included (LOCALE_DE, LOCALE_FR, LOCALE_ES).'],
  [/\bLicenseManager\.setLicenseKey\b/, 'Aurum Grid also uses LicenseManager.setLicenseKey (from @aurum-grid/enterprise) — replace the key with your Aurum Grid license key, and call registerEnterprise() once so Enterprise features (grouping, pivoting, server-side rows…) switch on.'],
];

export function migrateSource(code: string): MigrationResult {
  const changes: MigrationChange[] = [];
  const warnings: MigrationWarning[] = [];
  const lines = code.split('\n');
  const out = lines.map((line, idx) => {
    let next = line;
    for (const [re, rep] of IMPORT_MAP) next = next.replace(re, rep);
    for (const [re, rep] of IDENT_MAP) next = next.replace(re, rep);
    if (next !== line) changes.push({ line: idx + 1, rule: 'rewrite', before: line.trim(), after: next.trim() });
    for (const [re, msg] of WARN_PATTERNS) if (re.test(line)) warnings.push({ line: idx + 1, message: msg });
    return next;
  });
  // Several AG Grid stylesheets map to the one Aurum Grid stylesheet: keep the first import only.
  const seenSideEffect = new Set<string>();
  for (let i = 0; i < out.length; i++) {
    const m = /^\s*import\s+(['"])(@aurum-grid\/[\w-]+\/styles\.css)\1;?\s*$/.exec(out[i]);
    if (!m) continue;
    if (seenSideEffect.has(m[2])) {
      const at = changes.findIndex((c) => c.line === i + 1);
      const entry = { line: i + 1, rule: 'duplicate-import', before: lines[i].trim(), after: '(removed: same stylesheet already imported)' };
      if (at >= 0) changes[at] = entry;
      else changes.push(entry);
      out[i] = '\u0000';
    } else seenSideEffect.add(m[2]);
  }
  let result = out.filter((l) => l !== '\u0000').join('\n');
  if (/\bcreateGrid\(/.test(result) && !/\bcreateGrid\b[^(]/.test(result.replace(/createGrid\(/g, '')) && !/import[^;]*\bcreateGrid\b/.test(result)) {
    // `new Grid(...)` was rewritten: make sure createGrid is imported
    result = result.replace(/import\s*\{([^}]*)\}\s*from\s*(['"])@aurum-grid\/core\2/, (m, names: string, q: string) =>
      /\bcreateGrid\b/.test(names) ? m : `import {${names.replace(/\bGrid\b\s*,?/, '').trim() ? ` ${names.replace(/\bGrid\b\s*,?\s*/, '').trim()}, createGrid ` : ' createGrid '}} from ${q}@aurum-grid/core${q}`);
  }
  return { code: result, changes, warnings, changed: result !== code };
}

export { buildMigrationPrompt, reportFromPackageJson } from './prompt.js';
export type { ProjectReport, Framework } from './prompt.js';
