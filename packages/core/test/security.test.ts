import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, h, isSafeUrl, getPath, applyMask, type Grid } from '../src/index';

interface Acct { id: string; name: string; email: string; iban: string; balance: number }
const data = (): Acct[] => [
  { id: 'A1', name: 'Ada Lovelace', email: 'ada@example.com', iban: 'GB33BUKB20201555555555', balance: 1200 },
  { id: 'A2', name: 'Alan Turing', email: 'alan@example.org', iban: 'GB94BARC10201530093459', balance: 50 },
];
let grid: Grid<Acct> | null = null;
let host: HTMLElement | null = null;
afterEach(() => { grid?.destroy(); host?.remove(); grid = null; host = null; });
const make = (unmasked: string[] = []) => {
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
  grid = createGrid<Acct>(host, {
    rowData: data(), getRowId: ({ data: d }) => d.id, unmaskedColumns: unmasked,
    columnDefs: [
      { field: 'name' }, { field: 'email', mask: 'email', filter: 'text' }, { field: 'iban', mask: 'last4', editable: true },
      { field: 'balance', type: 'numericColumn', mask: 'full' },
    ],
  });
  return grid;
};

describe('DOM builder hardening', () => {
  it('applies styles through the CSSOM (strict-CSP safe) and never sets inline handlers', () => {
    const el = h('div', { style: 'left:10px;width:20px', onclick: 'alert(1)' as never });
    expect(el.style.left).toBe('10px');
    expect(el.getAttribute('onclick')).toBeNull();
  });
  it('drops dangerous URLs', () => {
    expect(h('a', { href: 'javascript:alert(1)' }).getAttribute('href')).toBeNull();
    expect(h('a', { href: ' JaVaScRiPt:alert(1)' }).getAttribute('href')).toBeNull();
    expect(h('img', { src: 'data:text/html,<script>' }).getAttribute('src')).toBeNull();
    expect(h('a', { href: 'https://example.com/x' }).getAttribute('href')).toBe('https://example.com/x');
    expect(isSafeUrl('#/pricing')).toBe(true);
    expect(isSafeUrl('vbscript:x')).toBe(false);
  });
  it('refuses prototype paths on read', () => {
    expect(getPath({}, '__proto__')).toBeUndefined();
    expect(getPath({ a: {} }, 'a.constructor')).toBeUndefined();
  });
});

describe('column masking', () => {
  it('masks built-in modes', () => {
    expect(applyMask('full', 'secret', 'secret')).toBe('••••••');
    expect(applyMask('last4', 'GB33BUKB20201555555555', 'GB33BUKB20201555555555')).toBe('•••• 5555');
    expect(applyMask('email', 'ada@example.com', 'ada@example.com')).toBe('a•••@•••.com');
    expect(applyMask('initials', 'Ada Lovelace', 'Ada Lovelace')).toBe('A. L.');
  });

  it('hides values in cells, CSV, JSON, getCellValue and the quick filter; disables sort, filter and edit', () => {
    const g = make();
    const n = g.getRowNode('A1')!;
    expect(g.getCellFormatted(n, 'iban')).toBe('•••• 5555');
    expect(g.getCellValue(n, 'balance')).toBe('••••••');
    const csv = g.getDataAsCsv({ returnOnly: true } as never);
    expect(csv).not.toContain('ada@example.com');
    expect(csv).not.toContain('GB33BUKB');
    expect(csv).not.toContain('1200');
    expect(g.getDataAsJson()).not.toContain('GB33BUKB');
    g.setQuickFilter('example.com');
    expect(g.getFilteredSortedLeaves().length).toBe(0);
    g.setQuickFilter('');
    const iban = g.getColumn('iban')!;
    expect(iban.sortable).toBe(false);
    expect(g.isCellEditable(iban, n)).toBe(false);
    expect(host!.querySelector('.agr-header-cell[data-col-id="email"] .agr-header-filter-btn')).toBeNull();
    expect(host!.textContent).not.toContain('ada@example.com');
  });

  it('reveals for authorised users and re-masks', () => {
    const g = make(['email']);
    const n = g.getRowNode('A1')!;
    expect(g.getCellFormatted(n, 'email')).toBe('ada@example.com');
    g.setColumnsUnmasked(['iban']);
    expect(g.getCellFormatted(n, 'iban')).toBe('GB33BUKB20201555555555');
    g.setColumnsUnmasked(['iban'], false);
    expect(g.isColumnMasked('iban')).toBe(true);
    expect(g.getCellFormatted(n, 'iban')).toBe('•••• 5555');
  });
});
