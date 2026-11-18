import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; g?: string }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const rows = (n = 3): R[] => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), name: `n${i + 1}` }));
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }], rowData: rows(), getRowId: ({ data }) => data.id, ...o }));
const overlay = () => host.querySelector<HTMLElement>('.agr-overlay')!;

describe('overlays (AG Grid)', () => {
  it('suppressOverlays / suppressNoRowsOverlay / suppressLoadingOverlay', () => {
    make({ rowData: [], suppressOverlays: ['noRows'] });
    expect(overlay().hidden).toBe(true);
    grid.destroy();
    make({ rowData: [], suppressNoRowsOverlay: true });
    expect(overlay().hidden).toBe(true);
    grid.destroy();
    make({ loading: true, suppressLoadingOverlay: true });
    expect(overlay().hidden).toBe(true);
  });
  it('noMatchingRows vs noRows types', () => {
    make();
    grid.setFilterModel({ name: { filterType: 'text', type: 'equals', filter: 'zzz' } });
    expect(overlay().dataset.overlayType).toBe('noMatchingRows');
    grid.setGridOption('rowData', []);
    expect(overlay().dataset.overlayType).toBe('noRows');
  });
  it('templates are sanitised HTML', () => {
    make({ rowData: [], overlayNoRowsTemplate: '<b class="mine">Nothing<script>bad()</script></b>' });
    expect(overlay().querySelector('.mine')!.textContent).toBe('Nothing');
    expect(overlay().querySelector('script')).toBeNull();
  });
  it('overlayComponent for every overlay, overlayComponentSelector, per-type params', () => {
    const Comp = (p: { overlayType: string; overlayText?: string }) => {
      const d = document.createElement('div');
      d.className = 'my-overlay';
      d.textContent = `${p.overlayType}:${p.overlayText ?? ''}`;
      return d;
    };
    make({ rowData: [], overlayComponent: Comp, overlayComponentParams: { noRows: { overlayText: 'empty!' } } });
    expect(overlay().querySelector('.my-overlay')!.textContent).toBe('noRows:empty!');
    grid.setGridOption('loading', true);
    expect(overlay().querySelector('.my-overlay')!.textContent).toBe('loading:');
    grid.destroy();
    const sel = vi.fn((p: { overlayType: string }) => (p.overlayType === 'loading' ? { component: Comp, params: { overlayText: 'wait' } } : undefined));
    make({ loading: true, overlayComponentSelector: sel });
    expect(overlay().querySelector('.my-overlay')!.textContent).toBe('loading:wait');
  });
  it('built-in overlay text from overlayComponentParams', () => {
    make({ loading: true, overlayComponentParams: { loading: { overlayText: 'Hang on' } } });
    expect(overlay().textContent).toContain('Hang on');
  });
  it('activeOverlay: a provided name, a component, undefined clears', () => {
    make();
    grid.setGridOption('activeOverlay', 'agExportingOverlay');
    expect(overlay().hidden).toBe(false);
    expect(overlay().dataset.overlayType).toBe('exporting');
    const Mine = (p: { extra: string }) => {
      const d = document.createElement('div');
      d.className = 'active-mine';
      d.textContent = p.extra;
      return d;
    };
    grid.setGridOption('activeOverlayParams', { extra: 'hi' });
    grid.setGridOption('activeOverlay', Mine);
    expect(overlay().querySelector('.active-mine')!.textContent).toBe('hi');
    grid.setGridOption('activeOverlay', undefined);
    expect(overlay().hidden).toBe(true);
  });
  it('loadingRows shows skeleton rows instead of the overlay', () => {
    make({ loading: true, loadingRows: { rowCount: 4 } });
    expect(overlay().classList.contains('agr-overlay-skeleton')).toBe(true);
    expect(overlay().querySelectorAll('.agr-skeleton-row').length).toBe(4);
  });
  it('processFileInput: the file overlay loads rows, or shows the error', () => {
    const proc = vi.fn((p: { files: File[]; success: (r: R[]) => void; fail: (m?: string) => void }) => {
      if (p.files[0].name === 'bad.csv') p.fail('Bad file');
      else p.success([{ id: '9', name: 'loaded' }]);
    });
    make({ rowData: [], processFileInput: proc as never });
    expect(overlay().dataset.overlayType).toBe('fileInput');
    const drop = (name: string) => {
      const e = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { files: [new File(['x'], name)] } });
      overlay().querySelector('.agr-file-drop')!.dispatchEvent(e);
    };
    drop('bad.csv');
    expect(overlay().querySelector('.agr-file-error')!.textContent).toBe('Bad file');
    drop('ok.csv');
    expect(grid.getDisplayedRowCount()).toBe(1);
    expect(overlay().hidden).toBe(true);
  });
  it('the exporting overlay shows while an export runs', () => {
    make();
    let during = '';
    (grid as unknown as { withExportingOverlay<T>(fn: () => T): T }).withExportingOverlay(() => (during = overlay().dataset.overlayType ?? ''));
    expect(during).toBe('exporting');
    expect(overlay().hidden).toBe(true);
  });
});

describe('pagination (AG Grid)', () => {
  it('suppressPaginationPanel and paginationPanels', () => {
    make({ pagination: true, paginationPageSize: 1, suppressPaginationPanel: true });
    expect(host.querySelector<HTMLElement>('.agr-paging')!.hidden).toBe(true);
    grid.destroy();
    make({ pagination: true, paginationPageSize: 1, paginationPanels: [{ type: 'pageSummary', suppressPageInput: true }, 'pageNumbers'] });
    const p = host.querySelector<HTMLElement>('.agr-paging')!;
    expect(p.querySelector('.agr-page-size')).toBeNull();
    expect(p.querySelector('.agr-paging-input')).toBeNull();
    expect(p.querySelectorAll('.agr-paging-number').length).toBe(3);
    p.querySelectorAll<HTMLButtonElement>('.agr-paging-number')[2].click();
    expect(grid.paginationGetCurrentPage()).toBe(2);
    grid.destroy();
    make({ pagination: true, paginationPanels: [] });
    expect(host.querySelector<HTMLElement>('.agr-paging')!.hidden).toBe(true);
  });
  it('the page input goes to a page', () => {
    make({ pagination: true, paginationPageSize: 1 });
    const inp = host.querySelector<HTMLInputElement>('.agr-paging-input')!;
    inp.value = '3';
    inp.dispatchEvent(new Event('change'));
    expect(grid.paginationGetCurrentPage()).toBe(2);
  });
  it('paginationNumberFormatter', () => {
    make({ pagination: true, paginationPageSize: 1, paginationNumberFormatter: (p) => `[${p.value}]` });
    expect(host.querySelector('.agr-paging-summary')!.textContent).toContain('[3]');
  });
  it('paginationAutoPageSize fits the height', () => {
    make({ pagination: true, paginationAutoPageSize: true, rowData: rows(50) });
    const g = grid as unknown as { bodyViewportHeight(): number; theme: { rowHeight: number } };
    Object.defineProperty(g, 'bodyViewportHeight', { value: () => 340 }); // 10 rows of 34px
    grid.setGridOption('paginationAutoPageSize', true);
    grid.paginationGoToPage(0);
    grid.setGridOption('rowData', rows(50));
    expect(grid.getDisplayedRowCount()).toBe(Math.floor(340 / g.theme.rowHeight));
    expect(grid.paginationGetTotalPages()).toBe(Math.ceil(50 / Math.floor(340 / g.theme.rowHeight)));
    expect(host.querySelector('.agr-page-size')).toBeNull();
  });
  it('paginationGetRowCount counts every page', () => {
    make({ pagination: true, paginationPageSize: 1 });
    expect(grid.paginationGetRowCount()).toBe(3);
  });
});

describe('scrolling & inputs', () => {
  it('scroll classes', () => {
    make({ alwaysShowHorizontalScroll: true, alwaysShowVerticalScroll: true, suppressPreventDefaultOnMouseWheel: true, suppressInputClearButton: true, scrollbarWidth: 9 });
    const root = host.querySelector<HTMLElement>('.agr-root')!;
    for (const c of ['agr-always-hscroll', 'agr-always-vscroll', 'agr-wheel-to-page', 'agr-no-input-clear']) expect(root.classList.contains(c)).toBe(true);
    expect(root.style.getPropertyValue('--agr-scrollbar-width')).toBe('9px');
    grid.destroy();
    make({ suppressHorizontalScroll: true });
    expect(host.querySelector('.agr-root')!.classList.contains('agr-no-hscroll')).toBe(true);
  });
  it('new rowData scrolls to the top unless suppressScrollOnNewData', () => {
    make({ rowData: rows(200), getRowId: undefined });
    const vp = host.querySelector<HTMLElement>('.agr-viewport')!;
    vp.scrollTop = 300;
    grid.setGridOption('rowData', rows(200));
    expect(vp.scrollTop).toBe(0);
    grid.destroy();
    make({ rowData: rows(200), getRowId: undefined, suppressScrollOnNewData: true });
    const vp2 = host.querySelector<HTMLElement>('.agr-viewport')!;
    vp2.scrollTop = 300;
    const before = vp2.scrollTop;
    grid.setGridOption('rowData', rows(200));
    expect(vp2.scrollTop).toBe(before);
  });
  it('suppressScrollWhenPopupsAreOpen stops wheel scrolling under an open menu; middle clicks', () => {
    make({ suppressScrollWhenPopupsAreOpen: true, suppressMiddleClickScrolls: true });
    grid.openColumnMenu(grid.getColumn('name')!);
    const wheel = new WheelEvent('wheel', { cancelable: true, deltaY: 10 });
    host.querySelector('.agr-viewport')!.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    const md = new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true });
    host.querySelector('.agr-cell')!.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);
  });
  it('grid inputs: autocomplete off by default, on with enableInputAutoComplete', () => {
    make({ columnDefs: [{ field: 'name', filter: 'text', floatingFilter: true }] });
    const inp = host.querySelector<HTMLInputElement>('.agr-floating-input')!;
    inp.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(inp.getAttribute('autocomplete')).toBe('off');
    grid.destroy();
    make({ enableInputAutoComplete: true, columnDefs: [{ field: 'name', filter: 'text', floatingFilter: true }] });
    const inp2 = host.querySelector<HTMLInputElement>('.agr-floating-input')!;
    inp2.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(inp2.getAttribute('autocomplete')).toBe('on');
  });
  it('debounceVerticalScrollbar draws rows after scrolling pauses', async () => {
    make({ debounceVerticalScrollbar: true, rowData: rows(500) });
    const vp = host.querySelector<HTMLElement>('.agr-viewport')!;
    const spy = vi.spyOn(grid as unknown as { renderRows(f: boolean): void }, 'renderRows');
    vp.scrollTop = 400;
    vp.dispatchEvent(new Event('scroll'));
    expect(spy).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 130));
    expect(spy).toHaveBeenCalled();
  });
});
