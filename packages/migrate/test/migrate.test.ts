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
  it('leaves unrelated code untouched', () => {
    const r = migrateSource('const grid = 1;');
    expect(r.changed).toBe(false);
  });
});
