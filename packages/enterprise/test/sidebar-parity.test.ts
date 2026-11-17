import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise, parseSideBar } from '../src/index';

interface R { a: number; b: string; c: number }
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
const make = (extra: Partial<GridOptions<R>>) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'a' }, { field: 'b' }, { field: 'c' }], rowData: [{ a: 1, b: 'x', c: 2 }], ...extra }));
const tabs = () => [...host.querySelectorAll<HTMLElement>('.agr-side-tab')].map((t) => t.dataset.panel);
const g = () => grid as any;

describe('sideBar forms (AG Grid rules)', () => {
  it('true: columns + filters, columns open', () => {
    make({ sideBar: true });
    expect(tabs()).toEqual(['columns', 'filters']);
    expect(g().getOpenedToolPanel()).toBe('columns');
  });
  it("'filters': just that panel, open", () => {
    make({ sideBar: 'filters' });
    expect(tabs()).toEqual(['filters']);
    expect(g().getOpenedToolPanel()).toBe('filters');
  });
  it('string[]: the listed panels, closed', () => {
    make({ sideBar: ['filters', 'columns'] });
    expect(tabs()).toEqual(['filters', 'columns']);
    expect(g().getOpenedToolPanel()).toBeNull();
  });
  it('AG component names, hiddenByDefault, hideButtons, labelKey', () => {
    make({ sideBar: { toolPanels: [{ id: 'cols', labelDefault: 'Cols', toolPanel: 'agColumnsToolPanel' }], defaultToolPanel: 'cols', hiddenByDefault: true, hideButtons: true } });
    expect(g().isSideBarVisible()).toBe(false);
    g().setSideBarVisible(true);
    expect(g().isSideBarVisible()).toBe(true);
    expect(host.querySelector<HTMLElement>('.agr-side-tabs')!.hidden).toBe(true);
    expect(host.querySelector('.agr-tool-columns')).not.toBeNull();
  });
  it('getSideBar returns the long form', () => {
    make({ sideBar: 'columns' });
    const sb = g().getSideBar();
    expect(sb.defaultToolPanel).toBe('columns');
    expect(sb.toolPanels[0]).toMatchObject({ id: 'columns', toolPanel: 'agColumnsToolPanel', labelKey: 'columns' });
    expect(parseSideBar(['filters-new'])!.toolPanels![0]).toMatchObject({ toolPanel: 'agNewFiltersToolPanel' });
  });
  it('setGridOption(sideBar) rebuilds the side bar', () => {
    make({ sideBar: 'columns' });
    grid.setGridOption('sideBar' as never, ['filters'] as never);
    expect(tabs()).toEqual(['filters']);
  });
});

describe('side bar API', () => {
  it('isToolPanelShowing / setSideBarPosition / refreshToolPanel', () => {
    const refresh = vi.fn(() => true);
    class P { el = document.createElement('div'); getGui() { return this.el; } refresh = refresh; }
    make({ sideBar: { toolPanels: ['columns', { id: 'p', labelDefault: 'P', toolPanel: P }] } });
    expect(g().isToolPanelShowing()).toBe(false);
    g().openToolPanel('p');
    expect(g().isToolPanelShowing()).toBe(true);
    g().refreshToolPanel();
    expect(refresh).toHaveBeenCalled();
    g().setSideBarPosition('left');
    expect(host.querySelector('.agr-side-bar')!.classList.contains('agr-side-left')).toBe(true);
    expect(g().getSideBar().position).toBe('left');
  });
  it('openToolPanel(id, parent) renders the panel outside the grid', () => {
    const outside = document.createElement('div');
    document.body.append(outside);
    make({ sideBar: true });
    g().openToolPanel('filters', outside);
    expect(outside.querySelector('.agr-tool-filters')).not.toBeNull();
    outside.remove();
  });
  it('toolPanelVisibleChanged on open and switch', () => {
    const ev = vi.fn();
    make({ sideBar: ['columns', 'filters'], onToolPanelVisibleChanged: ev } as Partial<GridOptions<R>>);
    g().openToolPanel('columns');
    g().openToolPanel('filters');
    expect(ev.mock.calls.map(([e]) => [e.key, e.visible])).toEqual([['columns', true], ['columns', false], ['filters', true]]);
  });
});

describe('resizing', () => {
  it('dragging the edge resizes within min/max and fires toolPanelSizeChanged', () => {
    const ev = vi.fn();
    make({ sideBar: { toolPanels: [{ id: 'columns', labelDefault: 'Columns', toolPanel: 'agColumnsToolPanel', width: 200, minWidth: 150, maxWidth: 300 }], defaultToolPanel: 'columns' }, onToolPanelSizeChanged: ev } as Partial<GridOptions<R>>);
    const panel = host.querySelector<HTMLElement>('.agr-side-panel')!;
    expect(panel.style.width).toBe('200px');
    const edge = host.querySelector<HTMLElement>('.agr-side-resize')!;
    edge.dispatchEvent(new MouseEvent('pointerdown', { clientX: 500, button: 0, bubbles: true }));
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 300 })); // 200 px wider → clamped at 300
    document.dispatchEvent(new MouseEvent('pointerup', {}));
    expect(panel.style.width).toBe('300px');
    expect(ev.mock.calls[0][0]).toMatchObject({ started: true, ended: false });
    expect(ev.mock.calls.at(-1)![0]).toMatchObject({ started: false, ended: true, width: 300 });
  });
});

describe('columns tool panel column options', () => {
  it('suppressColumnsToolPanel, lockVisible, toolPanelClass, column groups', () => {
    make({
      sideBar: 'columns',
      columnDefs: [
        { field: 'a', lockVisible: true, toolPanelClass: 'tp-a' },
        { headerName: 'Grp', groupId: 'grp', toolPanelClass: ['tp-grp'], children: [{ field: 'b', toolPanelClass: () => 'tp-b' }, { field: 'c', suppressColumnsToolPanel: true }] },
      ],
    } as Partial<GridOptions<R>>);
    const items = [...host.querySelectorAll<HTMLElement>('.agr-tool-list .agr-tool-item')];
    expect(items.map((i) => i.dataset.colId ?? `g:${i.dataset.groupId}`)).toEqual(['a', 'g:grp', 'b']);
    expect(items[0].classList.contains('tp-a')).toBe(true);
    expect(items[0].querySelector<HTMLInputElement>('input')!.disabled).toBe(true);
    expect(items[1].classList.contains('tp-grp')).toBe(true);
    expect(items[2].classList.contains('tp-b')).toBe(true);
    // the group checkbox hides its (listed) children
    const gcb = items[1].querySelector<HTMLInputElement>('input')!;
    gcb.checked = false;
    gcb.dispatchEvent(new Event('change'));
    expect(grid.getColumn('b')!.visible).toBe(false);
  });
  it('select all leaves locked columns alone; toolPanelParams hide sections', () => {
    make({ sideBar: { toolPanels: [{ id: 'columns', labelDefault: 'Columns', toolPanel: 'agColumnsToolPanel', toolPanelParams: { suppressColumnFilter: true, suppressRowGroups: true, suppressValues: true } }], defaultToolPanel: 'columns' }, columnDefs: [{ field: 'a', lockVisible: true }, { field: 'b' }, { field: 'c' }] } as Partial<GridOptions<R>>);
    expect(host.querySelector('.agr-tool-columns input[type="search"]')).toBeNull();
    expect(host.querySelector('.agr-tool-agg')).toBeNull();
    const all = host.querySelector<HTMLInputElement>('.agr-tool-select-all')!;
    all.checked = false;
    all.dispatchEvent(new Event('change'));
    expect(grid.getColumn('a')!.visible).toBe(true);
    expect(grid.getColumn('b')!.visible).toBe(false);
  });
  it('suppressFiltersToolPanel hides a column from the filters panel', () => {
    make({ sideBar: 'filters', columnDefs: [{ field: 'a', filter: true, suppressFiltersToolPanel: true }, { field: 'b', filter: true }] } as Partial<GridOptions<R>>);
    expect([...host.querySelectorAll<HTMLElement>('.agr-tool-filter')].map((d) => d.dataset.colId)).toEqual(['b']);
  });
  it('allowDragFromColumnsToolPanel: dropping a panel column on the header shows it there', () => {
    make({ sideBar: 'columns', allowDragFromColumnsToolPanel: true, columnDefs: [{ field: 'a' }, { field: 'b', hide: true }, { field: 'c' }] } as Partial<GridOptions<R>>);
    const item = host.querySelector<HTMLElement>('.agr-tool-item[data-col-id="b"]')!;
    expect(item.draggable).toBe(true);
    const dt = { data: {} as Record<string, string>, types: [] as string[], setData(k: string, v: string) { this.data[k] = v; this.types.push(k); }, getData(k: string) { return this.data[k] ?? ''; }, dropEffect: '', effectAllowed: '' };
    const fire = (el: Element, type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: dt });
      Object.defineProperty(e, 'clientX', { value: 0 });
      el.dispatchEvent(e);
      return e;
    };
    fire(item, 'dragstart');
    const header = host.querySelector('.agr-header')!;
    expect(fire(header, 'dragover').defaultPrevented).toBe(true);
    fire(header, 'drop');
    expect(grid.getColumn('b')!.visible).toBe(true);
  });
});

describe('getStatusPanel', () => {
  it('returns your status panel by key', () => {
    class Count { el = document.createElement('span'); hello() { return 'hi'; } getGui() { return this.el; } }
    make({ statusBar: { statusPanels: [{ statusPanel: Count, key: 'count' }, { statusPanel: 'agTotalRowCountComponent', key: 'total' }] } });
    expect(grid.getStatusPanel<Count>('count')!.hello()).toBe('hi');
    expect((grid.getStatusPanel<{ getGui(): HTMLElement }>('total')!).getGui()).toBeInstanceOf(HTMLElement);
    expect(grid.getStatusPanel('nope')).toBeUndefined();
  });
});
