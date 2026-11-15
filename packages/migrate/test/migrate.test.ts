import { describe, it, expect } from 'vitest';
import { migrateSource, buildMigrationPrompt, reportFromPackageJson } from '../src/index';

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
      "const cols = [{ field: 'a', filter: 'set' }, { field: 'b', filter: \"number\" }, { field: 'c', filter: 'multi' }];",
      'const onGridReady = (params) => params.api.autoSizeAllColumns();',
    ].join('\n'));
  });
  it('leaves unrelated code untouched', () => {
    const r = migrateSource('const grid = 1;');
    expect(r.changed).toBe(false);
  });
});

describe('Angular and the one-prompt migration', () => {
  it('rewrites the Angular component, template tag and import, and flags inputs to check', () => {
    const r = migrateSource([
      "import { AgGridAngular } from 'ag-grid-angular';",
      '<ag-grid-angular [rowData]="rows" [columnDefs]="cols" (gridReady)="ready($event)"></ag-grid-angular>',
    ].join('\n'));
    expect(r.code).toBe([
      "import { AurumGridAngular } from '@aurum-grid/angular';",
      '<aurum-grid-angular [rowData]="rows" [columnDefs]="cols" (gridReady)="ready($event)"></aurum-grid-angular>',
    ].join('\n'));
    expect(r.warnings[0].message).toMatch(/\[gridOptions\]/);
  });

  it('builds one prompt with the packages to install and every place left to fix', () => {
    const info = reportFromPackageJson({
      dependencies: { react: '^19', 'ag-grid-react': '^33', 'ag-grid-enterprise': '^33', 'ag-grid-community': '^33' },
      scripts: { build: 'vite build', test: 'vitest' },
    });
    expect(info).toMatchObject({ frameworks: ['react'], usesEnterprise: true });
    const prompt = buildMigrationPrompt({
      ...info, wrote: true,
      files: [{ path: 'src/Grid.tsx', changes: 3, warnings: [{ line: 12, message: 'Use @aurum-grid/charts createGridChart' }] }],
    }, 'pnpm');
    expect(prompt).toContain('pnpm remove ag-grid-react ag-grid-enterprise ag-grid-community');
    expect(prompt).toContain('pnpm add @aurum-grid/core @aurum-grid/react @aurum-grid/enterprise');
    expect(prompt).toContain('registerEnterprise({ licenseKey');
    expect(prompt).toContain('`src/Grid.tsx`\n  - line 12: Use @aurum-grid/charts createGridChart');
    expect(prompt).toContain('Run `pnpm build`, `pnpm test`');
    const community = buildMigrationPrompt({ ...reportFromPackageJson({ dependencies: { 'ag-grid-community': '^33' } }), wrote: false, files: [] });
    expect(community).toContain('MIT-licensed Aurum Grid Community is enough');
    expect(community).not.toContain('registerEnterprise');
  });
});

describe('newer AG Grid features', () => {
  it('flags theme objects and locale text with what to check', () => {
    const r = migrateSource([
      "const theme = themeQuartz.withParams({ accentColor: 'red' });",
      'const opts = { localeText: AG_GRID_LOCALE_DE };',
      "const col = { field: 'x', filter: 'agMultiColumnFilter', filterParams: { filters: [{ filter: 'agTextColumnFilter' }] } };",
    ].join('\n'));
    const msgs = r.warnings.map((w) => w.message).join(' ');
    expect(msgs).toMatch(/themeQuartz .* nearest built-in looks/);
    expect(msgs).toMatch(/LOCALE_EN/);
    expect(msgs).toMatch(/Multi filter/);
    expect(r.code).toContain("filter: 'multi'");
    expect(r.code).toContain("filter: 'text'");
  });
});
