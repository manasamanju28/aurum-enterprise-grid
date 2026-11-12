import { describe, it, expect } from 'vitest';
import { migrateSource } from '../src/index';

describe('migrateSource', () => {
  it('rewrites imports, components and column API calls', () => {
    const src = [
      "import { AgGridReact } from 'ag-grid-react';",
      "import 'ag-grid-community/styles/ag-grid.css';",
      "import 'ag-grid-community/styles/ag-theme-alpine.css';",
      "import { LicenseManager } from 'ag-grid-enterprise';",
      "const el = <div className=\"ag-theme-alpine\"><AgGridReact rowData={rows} /></div>;",
      'gridOptions.columnApi.setColumnVisible("price", false);',
      "rowModelType: 'serverSide',",
      "LicenseManager.setLicenseKey('old');",
    ].join('\n');
    const r = migrateSource(src);
    expect(r.code).toContain("import { AurumGrid } from '@aurum-grid/react';");
    expect(r.code).toContain("import '@aurum-grid/core/styles.css';");
    expect(r.code).toContain("from '@aurum-grid/enterprise'");
    expect(r.code).toContain('<AurumGrid rowData={rows} />');
    expect(r.code).toContain('gridApi.setColumnsVisible(["price"], false);');
    expect(r.warnings.map((w) => w.message).join(' ')).toMatch(/server-side/);
    expect(r.warnings.map((w) => w.message).join(' ')).toMatch(/license key/);
  });
  it('turns new Grid() into createGrid() and fixes the import', () => {
    const r = migrateSource("import { Grid } from 'ag-grid-community';\nnew Grid(el, gridOptions);");
    expect(r.code).toBe("import { createGrid } from '@aurum-grid/core';\ncreateGrid(el, gridOptions);");
  });
  it('maps filter names, event columnApi calls and duplicate stylesheet imports', () => {
    const r = migrateSource([
      "import 'ag-grid-community/styles/ag-grid.css';",
      "import 'ag-grid-community/styles/ag-theme-quartz.css';",
      "const cols = [{ field: 'a', filter: 'agSetColumnFilter' }, { field: 'b', filter: \"agNumberColumnFilter\" }, { field: 'c', filter: 'agMultiColumnFilter' }];",
      'const onGridReady = (params) => params.columnApi.autoSizeAllColumns();',
    ].join('\n'));
    expect(r.code).toBe([
      "import '@aurum-grid/core/styles.css';",
      "const cols = [{ field: 'a', filter: 'set' }, { field: 'b', filter: \"number\" }, { field: 'c', filter: 'agMultiColumnFilter' }];",
      'const onGridReady = (params) => params.api.autoSizeAllColumns();',
    ].join('\n'));
    expect(r.warnings.map((w) => w.message).join(' ')).toMatch(/Multi filters/);
  });
  it('leaves unrelated code untouched', () => {
    const r = migrateSource('const grid = 1;');
    expect(r.changed).toBe(false);
  });
});
