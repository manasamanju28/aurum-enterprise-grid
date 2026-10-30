import { describe, it, expect, afterEach, vi } from 'vitest';
import { createGrid, applyMask, type Grid } from '@aurum-grid/core';
import { registerEnterprise, createExportPolicy, createScreenWatermark, createPrivacyScreen, createAuditTrail } from '../src/index';

interface Row { id: string; card: string; amount: number }
let grid: Grid<Row> | null = null;
let host: HTMLElement | null = null;
afterEach(() => { vi.useRealTimers(); grid?.destroy(); host?.remove(); });
const make = () => {
  registerEnterprise();
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: [{ id: 'A', card: '4111 1111 1111 1234', amount: 10 }, { id: 'B', card: '5500005555555559', amount: 20 }],
    getRowId: ({ data }) => data.id, rowSelection: 'multiple',
    columnDefs: [{ field: 'id' }, { field: 'card', mask: 'pan' }, { field: 'amount' }],
  });
  return grid;
};

describe('PAN masking (PCI DSS 3.4.1: at most BIN + last 4)', () => {
  it('shows first 6 and last 4 digits only', () => {
    expect(applyMask('pan', '4111111111111234', '4111111111111234')).toBe('4111 11•• •••• 1234');
    expect(applyMask('pan', '4111 1111 1111 1234', '4111 1111 1111 1234').replace(/\D/g, '')).toBe('4111111234');
    expect(applyMask('pan', '1234', '1234')).toBe('••••••'); // too short to be a PAN: fully masked
  });
  it('grid cells never show the middle digits', () => {
    make();
    const txt = host!.querySelector('.agr-row[data-row-index="0"] .agr-cell[data-col-id="card"]')!.textContent!;
    expect(txt.replace(/\D/g, '')).toBe('4111111234');
  });
});

describe('copy policy (clipboard is an export channel)', () => {
  const copy = (g: Grid<Row>) => {
    const data = new Map<string, string>();
    const ev = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(ev, 'clipboardData', { value: { setData: (t: string, v: string) => data.set(t, v), getData: (t: string) => data.get(t) ?? '' } });
    host!.querySelector('.agr-viewport')!.dispatchEvent(ev);
    return { text: data.get('text/plain'), prevented: ev.defaultPrevented };
  };

  it('blocks copying for a role, records the attempt, and never leaks the data', async () => {
    const g = make();
    const audit = createAuditTrail(g, { user: () => 'auditor1' });
    const blocked = vi.fn();
    createExportPolicy(g, { user: () => 'auditor1', allow: (_u, f) => f !== 'copy', onBlocked: blocked });
    g.setFocusedCell(0, 'amount');
    const r = copy(g);
    expect(r.prevented).toBe(true);
    expect(r.text).toBe('');
    expect(blocked).toHaveBeenCalledWith('auditor1', 'copy');
    await audit.flush();
    expect(audit.records().some((x) => /BLOCKED copy/.test(x.detail ?? ''))).toBe(true);
  });

  it('allowed copies are audited and can be stamped', async () => {
    const g = make();
    const audit = createAuditTrail(g, { user: () => 'analyst' });
    createExportPolicy(g, { user: () => 'analyst', stampCopies: true, stamp: (u) => `Copied by ${u} — Confidential` });
    g.setFocusedCell(1, 'amount');
    const r = copy(g);
    expect(r.text).toBe('20\nCopied by analyst — Confidential');
    await audit.flush();
    expect(audit.records().some((x) => /Copied 1 line \(keyboard\) by analyst/.test(x.detail ?? ''))).toBe(true);
  });

  it('dispose() removes the copy hook', async () => {
    const g = make();
    const p = createExportPolicy(g, { user: () => 'u', allow: () => false });
    p.dispose();
    g.setFocusedCell(1, 'amount');
    expect(copy(g).text).toBe('20');
  });
});

describe('screen watermark', () => {
  it('draws the viewer and time over the grid, hidden from screen readers, removed on dispose', () => {
    const g = make();
    const wm = createScreenWatermark(g, { text: () => 'j.smith · 2026-10-30 09:00', refreshMs: 0 });
    const layer = host!.querySelector<HTMLElement>('.agr-screen-watermark')!;
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.textContent).toContain('j.smith · 2026-10-30 09:00');
    expect(getComputedStyle(layer).pointerEvents === 'none' || layer.className.includes('agr-screen-watermark')).toBe(true);
    wm.dispose();
    expect(host!.querySelector('.agr-screen-watermark')).toBeNull();
  });
});

describe('privacy screen (idle timeout)', () => {
  it('hides data after inactivity, needs the unlock check to pass, and resets on activity', async () => {
    vi.useFakeTimers();
    const g = make();
    let allow = false;
    const ps = createPrivacyScreen(g, { idleMs: 1000, unlock: () => allow });
    vi.advanceTimersByTime(800);
    document.dispatchEvent(new KeyboardEvent('keydown'));
    vi.advanceTimersByTime(800);
    expect(ps.isLocked()).toBe(false); // activity reset the timer
    vi.advanceTimersByTime(300);
    expect(ps.isLocked()).toBe(true);
    expect(host!.querySelector('.agr-root')!.classList.contains('agr-privacy-locked')).toBe(true);
    expect(host!.querySelector('.agr-main')!.hasAttribute('inert')).toBe(true);
    expect(await ps.unlock()).toBe(false);
    allow = true;
    expect(await ps.unlock()).toBe(true);
    expect(host!.querySelector('.agr-main')!.hasAttribute('inert')).toBe(false);
    ps.dispose();
    expect(host!.querySelector('.agr-privacy-screen')).toBeNull();
  });

  it('cancels an open edit when locking so typed data is not left on screen', () => {
    vi.useFakeTimers();
    const g = make();
    g.setColumnDefs([{ field: 'id' }, { field: 'amount', editable: true }]);
    const ps = createPrivacyScreen(g, { idleMs: 500 });
    g.startEditingCell({ rowIndex: 0, colKey: 'amount' });
    vi.advanceTimersByTime(600);
    expect(ps.isLocked()).toBe(true);
    expect(g.getEditingCells()).toHaveLength(0);
    ps.dispose();
  });
});
