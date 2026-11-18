import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type IFilter, type FilterComponentParams, type HeaderComponentParams, type RowNode } from '../src/index';

interface R { id: string; name: string; qty: number }
let host: HTMLDivElement;
let grid: Grid<R>;
const data = (): R[] => [
  { id: 'a', name: 'Apple', qty: 1 },
  { id: 'b', name: 'Banana', qty: 2 },
  { id: 'c', name: 'Cherry', qty: 3 },
];
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
});
const make = (extra: Partial<GridOptions<R>> = {}) => {
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'qty', type: 'numericColumn' }],
    rowData: data(),
    getRowId: ({ data: d }) => d.id,
    ...extra,
  });
  return grid;
};
const names = () => {
  const out: string[] = [];
  grid.forEachNodeAfterFilterAndSort((n) => out.push(n.data!.name));
  return out;
};

/** A minimum-quantity filter written exactly like an AG Grid IFilter class. */
class MinQtyFilter implements IFilter<R> {
  static created = 0;
  static destroyed = 0;
  private params!: FilterComponentParams<R>;
  private min: number | null = null;
  private gui = document.createElement('div');
  private input = document.createElement('input');
  init(params: FilterComponentParams<R>): void {
    MinQtyFilter.created++;
    this.params = params;
    this.input.className = 'min-input';
    this.input.addEventListener('input', () => {
      this.min = this.input.value === '' ? null : Number(this.input.value);
      this.params.filterChangedCallback();
    });
    this.gui.append(this.input);
  }
  getGui(): HTMLElement {
    return this.gui;
  }
  isFilterActive(): boolean {
    return this.min != null;
  }
  doesFilterPass({ node }: { node: RowNode<R> }): boolean {
    return Number(this.params.getValue(node)) >= (this.min ?? -Infinity);
  }
  getModel(): unknown {
    return this.min == null ? null : { min: this.min };
  }
  setModel(model: unknown): void {
    this.min = model ? (model as { min: number }).min : null;
    this.input.value = this.min == null ? '' : String(this.min);
  }
  destroy(): void {
    MinQtyFilter.destroyed++;
  }
}

describe('custom filter component (IFilter)', () => {
  it('filters rows, reports its model, and accepts setFilterModel', () => {
    make({ columnDefs: [{ field: 'name' }, { field: 'qty', filter: MinQtyFilter }] });
    expect(names()).toEqual(['Apple', 'Banana', 'Cherry']);
    grid.setFilterModel({ qty: { min: 2 } as never });
    expect(names()).toEqual(['Banana', 'Cherry']);
    expect(grid.getFilterModel()).toEqual({ qty: { min: 2 } });
    expect(grid.isColumnFilterActive('qty')).toBe(true);
    expect(host.querySelector('.agr-header-cell[data-col-id="qty"]')!.classList.contains('agr-header-filtered')).toBe(true);
    grid.setFilterModel(null);
    expect(names()).toEqual(['Apple', 'Banana', 'Cherry']);
    expect(grid.getFilterModel()).toEqual({});
  });
  it('its own UI drives filterChangedCallback from the popup', () => {
    make({ columnDefs: [{ field: 'name' }, { field: 'qty', filter: MinQtyFilter }] });
    grid.openFilterPopup('qty');
    const input = document.querySelector<HTMLInputElement>('.agr-filter-custom .min-input')!;
    expect(input).toBeTruthy();
    input.value = '3';
    input.dispatchEvent(new Event('input'));
    expect(names()).toEqual(['Cherry']);
    expect(grid.getColumnFilterInstance('qty')).toBeInstanceOf(MinQtyFilter);
  });
  it('combines with built-in filters and is destroyed with the grid', () => {
    const before = MinQtyFilter.destroyed;
    make({ columnDefs: [{ field: 'name' }, { field: 'qty', filter: MinQtyFilter }] });
    grid.setFilterModel({ qty: { min: 2 } as never, name: { filterType: 'text', type: 'contains', filter: 'an' } });
    expect(names()).toEqual(['Banana']);
    grid.destroy();
    expect(MinQtyFilter.destroyed).toBe(before + 1);
  });
  it('reports a clear error for a component that is not an IFilter', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    make({ columnDefs: [{ field: 'qty', filter: () => document.createElement('div') }] });
    expect(grid.getColumnFilterInstance('qty')).toBeNull();
    expect(err.mock.calls.some((c) => String(c[0]).includes('IFilter'))).toBe(true);
  });
});

describe('custom header component', () => {
  it('replaces the header content and can sort through params', () => {
    let params: HeaderComponentParams<R> | null = null;
    class Header {
      el = document.createElement('div');
      init(p: HeaderComponentParams<R>) {
        params = p;
        this.el.className = 'my-header';
        this.el.textContent = `${p.displayName}!`;
      }
      getGui() {
        return this.el;
      }
      destroy() {}
    }
    make({ columnDefs: [{ field: 'name', headerComponent: Header, headerComponentParams: { tag: 1 } }, { field: 'qty' }] });
    const cell = host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="name"]')!;
    expect(cell.querySelector('.my-header')!.textContent).toBe('Name!');
    expect(cell.querySelector('.agr-header-menu-btn')).toBeNull();
    expect(params!.tag).toBe(1);
    // clicking the custom header does not sort by itself
    cell.click();
    expect(grid.getSortModel()).toEqual([]);
    params!.progressSort();
    expect(grid.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
    params!.setSort('desc');
    expect(grid.getSortModel()).toEqual([{ colId: 'name', sort: 'desc' }]);
    params!.setSort(null);
    expect(grid.getSortModel()).toEqual([]);
  });
});

describe('editable header (Column Header Edit)', () => {
  it('double-click renames the column; Escape cancels', () => {
    make({ columnDefs: [{ field: 'name', editableHeader: true }, { field: 'qty' }] });
    const changed = vi.fn();
    grid.addEventListener('columnHeaderNameChanged', changed);
    const label = () => host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="name"] .agr-header-label')!;
    label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    let input = host.querySelector<HTMLInputElement>('.agr-header-edit')!;
    input.value = 'Fruit';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(label().textContent).toBe('Fruit');
    expect(grid.getColumn('name')!.headerName).toBe('Fruit');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(grid.getDataAsCsv().split(/\r?\n/)[0]).toBe('"Fruit","Qty"');
    expect(grid.getAuditLog().some((a) => a.action === 'rename' && a.newValue === 'Fruit')).toBe(true);
    label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    input = host.querySelector<HTMLInputElement>('.agr-header-edit')!;
    input.value = 'Nope';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(label().textContent).toBe('Fruit');
  });
  it('columns without editableHeader cannot be renamed', () => {
    make();
    host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="name"] .agr-header-label')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(host.querySelector('.agr-header-edit')).toBeNull();
  });
});

describe('custom floating filter', () => {
  it('receives the current model and sets the column filter', () => {
    const seen: unknown[] = [];
    make({
      columnDefs: [{
        field: 'name', floatingFilter: true,
        floatingFilterComponent: (p) => {
          seen.push(p.currentModel);
          const b = document.createElement('button');
          b.className = 'ff-btn';
          b.addEventListener('click', () => p.setModel({ filterType: 'text', type: 'startsWith', filter: 'b' }));
          return b;
        },
      }, { field: 'qty' }],
    });
    host.querySelector<HTMLElement>('.ff-btn')!.click();
    expect(names()).toEqual(['Banana']);
    expect(seen[seen.length - 1]).toEqual({ filterType: 'text', type: 'startsWith', filter: 'b' });
  });
});

describe('overlay components', () => {
  it('uses noRowsOverlayComponent and loadingOverlayComponent', () => {
    const destroy = vi.fn();
    make({
      rowData: [],
      noRowsOverlayComponent: (p) => {
        const el = document.createElement('div');
        el.className = 'my-empty';
        el.textContent = `Nothing here ${p.who}`;
        return { element: el, destroy };
      },
      noRowsOverlayComponentParams: { who: 'yet' },
      loadingOverlayComponent: class {
        getGui() {
          const el = document.createElement('div');
          el.className = 'my-loading';
          return el;
        }
      },
    });
    expect(host.querySelector('.my-empty')!.textContent).toBe('Nothing here yet');
    grid.showLoadingOverlay();
    expect(host.querySelector('.my-loading')).toBeTruthy();
    expect(destroy).toHaveBeenCalledTimes(1);
    grid.hideOverlay();
    grid.setGridOption('rowData', data());
    expect(host.querySelector<HTMLElement>('.agr-overlay')!.hidden).toBe(true);
    grid.showNoRowsOverlay();
    expect(host.querySelector<HTMLElement>('.agr-overlay')!.hidden).toBe(false);
    grid.hideOverlay();
    expect(host.querySelector<HTMLElement>('.agr-overlay')!.hidden).toBe(true);
  });
});

describe('status bar panels', () => {
  it('shows the chosen built-in panels and your own, aligned', () => {
    let created = 0;
    make({
      statusBar: {
        statusPanels: [
          { statusPanel: 'agTotalAndFilteredRowCountComponent', align: 'left' },
          { statusPanel: 'agSelectedRowCountComponent', align: 'center' },
          { statusPanel: (p) => { created++; const el = document.createElement('span'); el.className = 'my-panel'; el.textContent = String(p.label); return el; }, statusPanelParams: { label: 'Hi' }, align: 'right' },
        ],
      },
      rowSelection: 'multiple',
    });
    const bar = host.querySelector<HTMLElement>('.agr-status-bar')!;
    expect(bar.querySelector('.agr-status-left')!.textContent).toBe('Rows: 3');
    expect(bar.querySelector('.agr-status-right .my-panel')!.textContent).toBe('Hi');
    grid.setColumnFilterModel('name', { filterType: 'text', type: 'contains', filter: 'an' });
    expect(bar.querySelector('.agr-status-left')!.textContent).toBe('Rows: 1 of 3');
    grid.getRowNode('a')!.setSelected(true);
    expect(bar.querySelector('.agr-status-center')!.textContent).toBe('Selected: 1');
    expect(created).toBe(1); // created once, not on every repaint
  });
});

describe('tooltip component', () => {
  it('shows your component in the tooltip', async () => {
    vi.useFakeTimers();
    try {
      make({ columnDefs: [{ field: 'name', tooltipComponent: (p) => { const el = document.createElement('b'); el.className = 'tip'; el.textContent = `Tip: ${p.value}`; return el; } }], tooltipShowDelay: 10 });
      const cell = host.querySelector<HTMLElement>('.agr-body .agr-row[data-row-id="a"] [data-col-id="name"]')!;
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(20);
      expect(host.querySelector('.agr-tooltip .tip')!.textContent).toBe('Tip: Apple');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('component lifetimes', () => {
  it('a header component that can refresh is kept across header repaints; one that cannot is recreated', () => {
    let created = 0;
    let refreshed = 0;
    let destroyed = 0;
    class Keeps {
      el = document.createElement('span');
      init() { created++; }
      getGui() { return this.el; }
      refresh() { refreshed++; return true; }
      destroy() { destroyed++; }
    }
    make({ columnDefs: [{ field: 'name', headerComponent: Keeps }, { field: 'qty' }] });
    grid.setSortModel([{ colId: 'qty', sort: 'asc' }]);
    grid.setSortModel([{ colId: 'qty', sort: 'desc' }]);
    expect(created).toBe(1);
    expect(refreshed).toBeGreaterThan(0);
    grid.setColumnsVisible(['name'], false);
    expect(destroyed).toBe(1);
  });
  it('framework-style { element, update } components are updated, not recreated', () => {
    let made = 0;
    const update = vi.fn();
    make({ columnDefs: [{ field: 'name', headerComponent: () => { made++; return { element: document.createElement('i'), update, destroy() {} }; } }] });
    grid.setSortModel([{ colId: 'name', sort: 'asc' }]);
    expect(made).toBe(1);
    expect(update).toHaveBeenCalled();
  });
  it('pinned row nodes stay the same objects across repaints', () => {
    make({ pinnedTopRowData: [{ id: 't', name: 'T', qty: 1 }] });
    const n = grid.getPinnedTopRow(0)!;
    grid.setSortModel([{ colId: 'qty', sort: 'desc' }]);
    grid.setGridOption('rowHeight', 40);
    expect(grid.getPinnedTopRow(0)).toBe(n);
    n.setDataValue('qty', 5);
    expect(host.querySelector('.agr-pinned-top [data-col-id="qty"]')!.textContent).toBe('5');
  });
});
