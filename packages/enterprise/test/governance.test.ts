import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise, createAuditTrail, verifyAuditChain, takeSnapshot, compareSnapshots, highlightChanges, detectAnomalies, highlightAnomalies, readXlsx, blobBytes } from '../src/index';

interface Row { id: string; desk: string; amount: number; iban?: string }
let grid: Grid<Row> | null = null;
let host: HTMLElement | null = null;
afterEach(() => { grid?.destroy(); host?.remove(); });
const make = (rows: Row[]) => {
  registerEnterprise();
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: rows, getRowId: ({ data }) => data.id,
    columnDefs: [{ field: 'id' }, { field: 'desk', editable: true }, { field: 'amount', type: 'numericColumn', editable: true }, { field: 'iban', mask: 'last4' }],
  });
  return grid;
};
const base = (): Row[] => Array.from({ length: 20 }, (_, i) => ({ id: `R${i}`, desk: i % 2 ? 'FX' : 'Rates', amount: 100 + (i % 5), iban: `GB00TEST000000000${String(i).padStart(4, '0')}` }));

describe('audit trail', () => {
  it('records who changed what, chains hashes and detects tampering', async () => {
    const g = make(base());
    let user = 'alice';
    const seen: string[] = [];
    const audit = createAuditTrail(g, { user: () => user, onRecord: (r) => seen.push(r.hash) });
    g.setCellValue(g.getRowNode('R1')!, 'amount', 999);
    user = 'bob';
    g.setCellValue(g.getRowNode('R1')!, 'desk', 'Credit');
    await audit.flush();
    const recs = audit.records();
    expect(recs).toHaveLength(2);
    expect(recs[0]).toMatchObject({ seq: 1, user: 'alice', action: 'edit', rowId: 'R1', colId: 'amount', oldValue: '101', newValue: '999' });
    expect(recs[1].prevHash).toBe(recs[0].hash);
    expect(seen).toEqual(recs.map((r) => r.hash));
    expect(audit.historyFor('R1', 'desk')).toHaveLength(1);
    expect((await audit.verify()).ok).toBe(true);
    const forged = JSON.parse(audit.toJson());
    forged[0].newValue = '5';
    expect(await verifyAuditChain(forged)).toMatchObject({ ok: false, brokenAt: 1 });
    expect(audit.toCsv()).toContain('alice');
    expect(host!.querySelector('.agr-cell-has-history')).toBeTruthy();
    audit.dispose();
  });
});

describe('snapshot compare', () => {
  it('finds changed cells, added and removed rows', () => {
    const g = make(base());
    const before = takeSnapshot(g, ['desk', 'amount']);
    g.setCellValue(g.getRowNode('R2')!, 'amount', 1);
    g.applyTransaction({ add: [{ id: 'NEW', desk: 'FX', amount: 7 }], remove: [{ id: 'R3', desk: 'FX', amount: 103 }] });
    const d = compareSnapshots(before, takeSnapshot(g, ['desk', 'amount']));
    expect(d.added).toEqual(['NEW']);
    expect(d.removed).toEqual(['R3']);
    expect(d.changed.get('R2')?.get('amount')).toEqual({ from: 102, to: 1 });
    const hl = highlightChanges(g, before);
    expect(hl.diff().changedCells).toBe(1);
    hl.dispose();
  });
});

describe('anomaly detection', () => {
  it('flags robust outliers with a reason and skips masked columns', () => {
    const rows = base();
    rows[7].amount = 100_000;
    const g = make(rows);
    const a = detectAnomalies(g);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ rowId: 'R7', colId: 'amount', direction: 'high' });
    expect(a[0].reason).toMatch(/unusually high/);
    const hl = highlightAnomalies(g);
    expect(hl.anomalies()).toHaveLength(1);
    hl.dispose();
  });
});

describe('masked columns in Excel export', () => {
  it('never writes raw masked values', async () => {
    const g = make(base());
    const api = g as unknown as { getDataAsExcel: (p?: object) => Uint8Array | Blob };
    const out = api.getDataAsExcel({});
    const bytes = out instanceof Uint8Array ? out : new Uint8Array(await blobBytes(out as Blob));
    const sheets = await readXlsx(bytes);
    const cells = JSON.stringify(sheets);
    expect(cells).toContain('•••• ');
    expect(cells).not.toContain('GB00TEST');
  });
});
