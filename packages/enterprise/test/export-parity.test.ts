import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise, unzip, blobBytes, readWorkbook } from '../src/index';

interface R { id: string; region: string; desk: string; pnl: number; when?: string }
const data: R[] = [
  { id: '1', region: 'EMEA', desk: 'FX', pnl: 100, when: '2026-01-02' },
  { id: '2', region: 'EMEA', desk: 'Rates', pnl: -40, when: '2026-02-03' },
  { id: '3', region: 'APAC', desk: 'FX', pnl: 70, when: '2026-03-04' },
];
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'id' }, { field: 'region' }, { field: 'desk' }, { field: 'pnl' }],
    rowData: data.map((r) => ({ ...r })),
    getRowId: ({ data: d }) => d.id,
    ...o,
  }));
const lines = (csv: string) => csv.split('\r\n');
const xml = async (blob: Blob, part: string) => new TextDecoder().decode((await unzip(new Uint8Array(await blobBytes(blob)))).get(part)!);

describe('CSV export (AG Grid params)', () => {
  it('columnSeparator, suppressQuotes, columnKeys with Column objects, skipColumnHeaders', () => {
    make();
    expect(lines(grid.getDataAsCsv({ columnSeparator: ';', suppressQuotes: true, columnKeys: ['id', grid.getColumn('pnl')!] }))).toEqual(['Id;Pnl', '1;100', '2;-40', '3;70']);
    expect(lines(grid.getDataAsCsv({ skipColumnHeaders: true, columnKeys: ['id'] }))).toEqual(['"1"', '"2"', '"3"']);
  });
  it('callbacks: processCellCallback, processHeaderCallback, shouldRowBeSkipped', () => {
    make();
    const csv = grid.getDataAsCsv({
      suppressQuotes: true, columnKeys: ['id', 'pnl'],
      processHeaderCallback: ({ column }) => column.colId.toUpperCase(),
      processCellCallback: ({ value, column, formatValue }) => (column.colId === 'pnl' ? `${formatValue(value)}!` : String(value)),
      shouldRowBeSkipped: ({ node }) => node.data!.id === '2',
    });
    expect(lines(csv)).toEqual(['ID,PNL', '1,100!', '3,70!']);
  });
  it('prependContent / appendContent / getCustomContentBelowRow', () => {
    make();
    const csv = grid.getDataAsCsv({
      suppressQuotes: true, columnKeys: ['id'],
      prependContent: [[{ data: { value: 'Report' }, mergeAcross: 1 }]],
      appendContent: 'end',
      getCustomContentBelowRow: ({ node }) => (node.data!.id === '1' ? [[{ data: { value: 'note' } }]] : undefined),
    });
    expect(lines(csv)).toEqual(['Report,', 'Id', '1', 'note', '2', '3', 'end']);
  });
  it('column group headers, allColumns and defaultCsvExportParams', () => {
    make({
      columnDefs: [{ headerName: 'Where', children: [{ field: 'region' }, { field: 'desk' }] }, { field: 'pnl' }, { field: 'id', hide: true }],
      defaultCsvExportParams: { suppressQuotes: true },
    });
    expect(lines(grid.getDataAsCsv()).slice(0, 2)).toEqual(['Where,,', 'Region,Desk,Pnl']);
    expect(lines(grid.getDataAsCsv({ allColumns: true, skipColumnGroupHeaders: true }))[0]).toBe('Region,Desk,Pnl,Id');
  });
  it('group rows: " -> key" in the group column; skipRowGroups; processRowGroupCallback; rowPositions', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'pnl', aggFunc: 'sum' }], defaultCsvExportParams: { suppressQuotes: true } });
    const out = lines(grid.getDataAsCsv());
    expect(out[0]).toBe('Group,Pnl');
    expect(out[1]).toBe(' -> EMEA,60');
    // data rows have no group value in the group column (AG Grid)
    expect(out).toContain(',100');
    expect(lines(grid.getDataAsCsv({ skipRowGroups: true }))).toEqual(['Pnl', '100', '-40', '70']);
    expect(lines(grid.getDataAsCsv({ processRowGroupCallback: ({ node }) => `[${node.key}]` }))[1]).toBe('[EMEA],60');
    expect(lines(grid.getDataAsCsv({ rowPositions: [{ rowIndex: 1 }] }))).toEqual(['Group,Pnl', ' -> APAC,70']);
  });
  it('onlySelected / onlySelectedAllPages / exportedRows', () => {
    make({ rowSelection: { mode: 'multiRow' }, defaultCsvExportParams: { suppressQuotes: true, columnKeys: ['id'] } });
    grid.getRowNode('3')!.setSelected(true);
    grid.setFilterModel({ pnl: { filterType: 'number', type: 'lessThan', filter: 50 } });
    expect(lines(grid.getDataAsCsv({ onlySelected: true }))).toEqual(['Id']);
    expect(lines(grid.getDataAsCsv({ onlySelectedAllPages: true }))).toEqual(['Id', '3']);
    expect(lines(grid.getDataAsCsv({ exportedRows: 'all' }))).toEqual(['Id', '1', '2', '3']);
  });
  it("exportedRows 'all' with row grouping groups every row, filtered out or not; the grid keeps its filter", () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk' }, { field: 'pnl', aggFunc: 'sum' }], groupDefaultExpanded: -1, defaultCsvExportParams: { suppressQuotes: true } });
    grid.setFilterModel({ desk: { filterType: 'text', type: 'equals', filter: 'FX' } });
    expect(lines(grid.getDataAsCsv({ exportedRows: 'all' }))).toEqual(['Group,Desk,Pnl', ' -> EMEA,,60', ',FX,100', ',Rates,-40', ' -> APAC,,70', ',FX,70']);
    expect(lines(grid.getDataAsCsv())).toEqual(['Group,Desk,Pnl', ' -> EMEA,,100', ',FX,100', ' -> APAC,,70', ',FX,70']);
    expect(grid.getDisplayedRowCount()).toBe(4);
  });
  it('fileName as a function', () => {
    make();
    expect(grid.exportFileName(({ context }) => `x-${context}.csv`, 'd')).toBe('x-undefined.csv');
  });
});

describe('Excel export (AG Grid params)', () => {
  it('excelStyles from cellClass / cellClassRules / header, with number formats and dateTime', async () => {
    make({
      columnDefs: [
        { field: 'id' },
        { field: 'pnl', cellClass: 'money', cellClassRules: { neg: (p: { value: unknown }) => (p.value as number) < 0 } },
        { field: 'when', cellClass: 'date' },
      ],
      excelStyles: [
        { id: 'header', font: { bold: true, color: '#FF0000' } },
        { id: 'money', numberFormat: { format: '#,##0.000' } },
        { id: 'neg', interior: { color: '#FFCCCC', pattern: 'Solid' } },
        { id: 'date', dataType: 'dateTime', numberFormat: { format: 'dd/mm/yyyy' } },
      ],
    });
    const blob = grid.getDataAsExcel({ author: 'Ops' });
    const styles = await xml(blob, 'xl/styles.xml');
    expect(styles).toContain('formatCode="#,##0.000"');
    expect(styles).toContain('formatCode="dd/mm/yyyy"');
    expect(styles).toContain('<color rgb="FFFF0000"/>');
    expect(styles).toContain('<fgColor rgb="FFFFCCCC"/>');
    const sheet = await xml(blob, 'xl/worksheets/sheet1.xml');
    // 2026-01-02 → Excel serial 46024
    expect(sheet).toMatch(/<c r="C2" s="\d+"><v>46024<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="B3" s="\d+"><v>-40<\/v><\/c>/);
    expect(await xml(blob, 'docProps/core.xml')).toContain('<dc:creator>Ops</dc:creator>');
  });
  it('freeze panes, column widths, row heights, merged group headers and a table', async () => {
    make({ columnDefs: [{ headerName: 'Where', children: [{ field: 'region' }, { field: 'desk' }] }, { field: 'pnl' }] });
    const blob = grid.getDataAsExcel({ freezeRows: 'headers', freezeColumns: 1, columnWidth: 140, rowHeight: 20, exportAsExcelTable: { name: 'Trades' }, sheetName: 'P&L' });
    const sheet = await xml(blob, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('xSplit="1" ySplit="2"');
    expect(sheet).toContain('<mergeCell ref="A1:B1"/>');
    expect(sheet).toContain('width="20"');
    expect(sheet).toContain('ht="15" customHeight="1"');
    const table = await xml(blob, 'xl/tables/table1.xml');
    expect(table).toContain('name="Trades"');
    expect(table).toContain('ref="A2:C5"');
    expect(await xml(blob, 'xl/workbook.xml')).toContain('name="P&amp;L"');
  });
  it('column outlines follow nested column groups (columns shown only when a group is open)', async () => {
    make({
      columnDefs: [
        { field: 'region' },
        { headerName: 'Figures', openByDefault: true, children: [
          { field: 'pnl' },
          { headerName: 'Detail', columnGroupShow: 'open', openByDefault: true, children: [{ field: 'desk' }, { field: 'qty', columnGroupShow: 'open' } as never] },
        ] },
      ] as never,
    });
    const sheet = await xml(grid.getDataAsExcel({ allColumns: true }), 'xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<col min="1" max="1" width="[\d.]+" customWidth="1"\/>/);
    expect(sheet).toMatch(/<col min="3" max="3" width="[\d.]+" customWidth="1" outlineLevel="1"\/>/);
    expect(sheet).toMatch(/<col min="4" max="4" width="[\d.]+" customWidth="1" outlineLevel="2"\/>/);
    expect(sheet).toContain('outlineLevelCol="2"');
  });
  it('row outline for groups, rowGroupExpandState, prepend content with styles, page setup and header / footer', async () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'pnl', aggFunc: 'sum' }], excelStyles: [{ id: 'title', font: { size: 16 } }] });
    const blob = grid.getDataAsExcel({
      rowGroupExpandState: 'collapsed',
      prependContent: [{ cells: [{ data: { type: 'String', value: 'Desk P&L' }, styleId: 'title', mergeAcross: 1 }] }],
      pageSetup: { orientation: 'Landscape', pageSize: 'A4' },
      headerFooterConfig: { all: { footer: [{ value: 'Page &[Page] of &[Pages]', position: 'Center' }] } },
    });
    const sheet = await xml(blob, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('outlineLevel="1" hidden="1"');
    expect(sheet).toContain('<mergeCell ref="A1:B1"/>');
    expect(sheet).toContain('<pageSetup paperSize="9" orientation="landscape"/>');
    expect(sheet).toContain('<oddFooter>&amp;CPage &amp;P of &amp;N</oddFooter>');
    expect(await xml(blob, 'xl/styles.xml')).toContain('<sz val="16"/>');
  });
  it('several sheets: getSheetDataForExcel + getMultipleSheetsAsExcel', async () => {
    make();
    const a = grid.getSheetDataForExcel({ sheetName: 'All' });
    const b = grid.getSheetDataForExcel({ sheetName: 'FX', shouldRowBeSkipped: ({ node }) => node.data!.desk !== 'FX' });
    const blob = grid.getMultipleSheetsAsExcel({ data: [a, b] });
    const sheets = await readWorkbook(await blobBytes(blob));
    expect(sheets.map((s) => s.name)).toEqual(['All', 'FX']);
    expect(sheets[1].rows.length).toBe(2);
    expect(() => grid.getMultipleSheetsAsExcel({ data: ['nope'] })).toThrow();
  });
  it('autoConvertFormulas and defaultExcelExportParams', async () => {
    make({ columnDefs: [{ field: 'desk' }], rowData: [{ id: 'f', region: '', desk: '=1+2', pnl: 0 }], defaultExcelExportParams: { autoConvertFormulas: true } });
    const sheet = await xml(grid.getDataAsExcel(), 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<f>1+2</f>');
  });
});

describe('PDF export', () => {
  const text = async (blob: Blob) => {
    const bytes = new Uint8Array(await blobBytes(blob));
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return s;
  };
  it('writes a PDF with the header, rows, title, footer placeholders and a link', async () => {
    make({ defaultPdfExportParams: { documentTitle: 'Desk report' } });
    const blob = grid.getDataAsPdf({
      headerFooterConfig: { all: { footer: [{ value: 'Page &[Page] of &[Pages]', position: 'Center' }] } },
      processCellHyperlinkCallback: ({ column, value }) => (column.colId === 'id' ? `https://example.com/${value}` : null),
      watermark: { text: 'DRAFT' },
    });
    expect(blob.type).toBe('application/pdf');
    const s = await text(blob);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('(Desk report) Tj');
    expect(s).toContain('(Region) Tj');
    expect(s).toContain('(EMEA) Tj');
    expect(s).toContain('(Page 1 of 1) Tj');
    expect(s).toContain('/URI (https://example.com/1)');
    expect(s).toContain('(DRAFT) Tj');
    expect(s).toContain('/BaseFont /Helvetica-Bold');
    expect(s).toMatch(/\/Count 1 >>/);
  });
  it('breaks pages and repeats the header row', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: String(i), region: 'R', desk: 'D', pnl: i }));
    make({ rowData: many });
    const s = await text(grid.getDataAsPdf({ page: { size: 'A4', orientation: 'portrait' } }));
    const pages = Number(/\/Count (\d+)/.exec(s)![1]);
    expect(pages).toBeGreaterThan(1);
    expect(s.split('(Region) Tj').length - 1).toBe(pages);
    const once = await text(grid.getDataAsPdf({ repeatHeader: false, page: { orientation: 'portrait' } }));
    expect(once.split('(Region) Tj').length - 1).toBe(1);
  });
  it('processStyleCallback colours cells', async () => {
    make();
    const s = await text(grid.getDataAsPdf({ processStyleCallback: ({ type, value }) => (type === 'cell' && value === -40 ? { backgroundColor: '#ff0000' } : undefined) }));
    expect(s).toContain('1 0 0 rg');
  });
});
