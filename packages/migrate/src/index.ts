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
  [/(['"])ag-charts-(community|enterprise)\1/g, `$1@aurum-grid/charts$1`],
];

const IDENT_MAP: Array<[RegExp, string, string]> = [
  [/\bAgGridReact\b/g, 'AurumGrid', 'react-component'],
  [/\bAgGridVue\b/g, 'AurumGrid', 'vue-component'],
  [/\bGridOptions\b/g, 'GridOptions', 'types'],
  [/\bnew\s+Grid\s*\(/g, 'createGrid(', 'new-grid'],
  [/\bgridOptions\.api\b/g, 'gridApi', 'grid-options-api'],
  [/\bgridOptions\.columnApi\b/g, 'gridApi', 'column-api'],
  [/\bcolumnApi\.(getColumnState|applyColumnState|setColumnVisible|setColumnsVisible|autoSizeAllColumns|autoSizeColumns|getAllDisplayedColumns)\b/g, 'gridApi.$1', 'column-api'],
  [/\bsetColumnVisible\(\s*([^,]+),/g, 'setColumnsVisible([$1],', 'set-column-visible'],
  [/\bsetQuickFilter\(/g, 'setQuickFilter(', 'quick-filter'],
  [/\bag-theme-(alpine|quartz|balham|material)(-dark)?\b/g, 'aurum-grid-host', 'theme-class'],
];

const WARN_PATTERNS: Array<[RegExp, string]> = [
  [/\bModuleRegistry\.register(Modules)?\s*\(\s*\[?\s*(AllCommunityModule|ClientSideRowModelModule)/, 'Community modules are built in to @aurum-grid/core — this registration can be removed.'],
  [/\bserverSideDatasource\b|\browModelType:\s*['"]serverSide['"]/, "Aurum Grid's server-side model is the infinite row model plus createServerSideDatasource(); server-side grouping is not yet supported."],
  [/\bfillHandle\b|\benableFillHandle\b/, 'Fill handle is not supported yet.'],
  [/\bframeworkComponents\b/, "Use `components` and the adapter's reactCellRenderer()/vueCellRenderer() wrappers."],
  [/\bcellRendererFramework\b/, 'Wrap the component with reactCellRenderer(Component) and pass it as cellRenderer.'],
  [/\benableCharts\b|\bcreateRangeChart\b/, 'Use @aurum-grid/charts createGridChart(grid, el, {...}) for integrated charts.'],
  [/\bthemeQuartz\b|\bthemeAlpine\b|\bthemeBalham\b/, "Theming API objects aren't supported; pass theme: 'light' | 'dark' | 'material' | 'fluent' | 'bootstrap' | 'high-contrast' | 'aurum' | 'ivory'."],
  [/\bLicenseManager\.setLicenseKey\b/, 'Aurum Grid also uses LicenseManager.setLicenseKey — replace the key with your Aurum Grid license key.'],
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
  let result = out.join('\n');
  if (/\bcreateGrid\(/.test(result) && !/\bcreateGrid\b[^(]/.test(result.replace(/createGrid\(/g, '')) && !/import[^;]*\bcreateGrid\b/.test(result)) {
    // `new Grid(...)` was rewritten: make sure createGrid is imported
    result = result.replace(/import\s*\{([^}]*)\}\s*from\s*(['"])@aurum-grid\/core\2/, (m, names: string, q: string) =>
      /\bcreateGrid\b/.test(names) ? m : `import {${names.replace(/\bGrid\b\s*,?/, '').trim() ? ` ${names.replace(/\bGrid\b\s*,?\s*/, '').trim()}, createGrid ` : ' createGrid '}} from ${q}@aurum-grid/core${q}`);
  }
  return { code: result, changes, warnings, changed: result !== code };
}
