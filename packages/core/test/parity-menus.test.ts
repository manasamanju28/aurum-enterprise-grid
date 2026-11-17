import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  document.querySelectorAll('.agr-popup-layer').forEach((e) => e.remove());
});
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'qty' }],
    rowData: [{ id: 'a', name: 'Apple', qty: 1 }, { id: 'b', name: 'Banana', qty: 2 }],
    getRowId: ({ data }) => data.id,
    ...extra,
  }));
const labels = (root: ParentNode = document) => Array.from(root.querySelectorAll('.agr-popup .agr-menu-item .agr-menu-label')).map((e) => e.textContent);
const cell = (row: string, col: string) => host.querySelector<HTMLElement>(`.agr-row[row-id="${row}"] [col-id="${col}"], [data-row-id="${row}"] [data-col-id="${col}"]`);
const rightClick = (el: Element, init: MouseEventInit = {}) => {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, ...init });
  el.dispatchEvent(e);
  return e;
};

describe('menus (AG Grid parity)', () => {
  it('colDef.mainMenuItems takes AG item names and custom items', () => {
    const action = vi.fn();
    make({ columnDefs: [{ field: 'name', mainMenuItems: ['sortAscending', 'separator', 'pinSubMenu', { name: 'Mine', action }] }, { field: 'qty' }] });
    grid.openColumnMenu(grid.getColumn('name')!);
    expect(labels()).toEqual(['Sort ascending', 'Pin column', 'Mine']);
    (Array.from(document.querySelectorAll<HTMLButtonElement>('.agr-popup .agr-menu-item')).find((b) => b.textContent?.includes('Mine')))!.click();
    expect(action).toHaveBeenCalled();
  });

  it('getMainMenuItems receives the default names', () => {
    let defaults: string[] = [];
    make({ getMainMenuItems: (p) => ((defaults = p.defaultItems), ['autoSizeThis']) });
    grid.openColumnMenu(grid.getColumn('qty')!);
    expect(defaults).toContain('pinSubMenu');
    expect(labels()).toEqual(['Autosize this column']);
  });

  it('getContextMenuItems builds the cell menu from names', () => {
    make({ getContextMenuItems: () => ['copy', 'csvExport'] });
    grid.showContextMenu({ rowNode: grid.getRowNode('a')!, column: 'name' });
    expect(labels()).toEqual(['Copy', 'CSV (.csv)']);
  });

  it('postProcessPopup sees the popup type', () => {
    const post = vi.fn();
    make({ postProcessPopup: post, getContextMenuItems: () => ['copy'] });
    grid.showContextMenu({ rowNode: grid.getRowNode('a')!, column: 'name' });
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'contextMenu', ePopup: expect.any(HTMLElement) }));
  });

  it('showColumnChooser / hideColumnChooser toggle columns', () => {
    make();
    grid.showColumnChooser();
    const boxes = document.querySelectorAll<HTMLInputElement>('.agr-chooser-popup .agr-chooser-item input');
    expect(boxes.length).toBe(2);
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));
    expect(grid.getColumn('qty')!.visible).toBe(false);
    grid.hideColumnChooser();
    expect(document.querySelector('.agr-chooser-popup')).toBeNull();
  });

  it('legacy column menu tabs (menuTabs)', () => {
    make({ columnMenu: 'legacy', columnDefs: [{ field: 'name', menuTabs: ['generalMenuTab', 'columnsMenuTab'] }, { field: 'qty' }] } as Partial<GridOptions<R>>);
    grid.openColumnMenu(grid.getColumn('name')!);
    expect(document.querySelectorAll('.agr-menu-tab').length).toBe(2);
  });

  it('suppressContextMenu + preventDefaultOnContextMenu blocks the browser menu too', () => {
    make({ suppressContextMenu: true, preventDefaultOnContextMenu: true });
    const target = cell('a', 'name') ?? host.querySelector('.agr-cell')!;
    expect(rightClick(target).defaultPrevented).toBe(true);
    expect(document.querySelector('.agr-context-popup')).toBeNull();
  });

  it('allowContextMenuWithControlKey leaves Ctrl+right-click to the browser', () => {
    make({ allowContextMenuWithControlKey: true, getContextMenuItems: () => ['copy'] });
    const target = cell('a', 'name') ?? host.querySelector('.agr-cell')!;
    expect(rightClick(target, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(document.querySelector('.agr-context-popup')).toBeNull();
    rightClick(target);
    expect(document.querySelector('.agr-context-popup')).not.toBeNull();
  });

  it('popupParent hosts popups outside the grid', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    make({ popupParent: parent, getContextMenuItems: () => ['copy'] });
    grid.showContextMenu({ rowNode: grid.getRowNode('a')!, column: 'name' });
    expect(parent.querySelector('.agr-popup-layer .agr-context-popup')).not.toBeNull();
    expect(host.querySelector('.agr-context-popup')).toBeNull();
    grid.destroy();
    expect(parent.querySelector('.agr-popup-layer')).toBeNull();
    parent.remove();
  });

  it('suppressMenuHide keeps the header menu button visible', () => {
    make({ suppressMenuHide: true });
    expect(host.querySelector('.agr-root')!.classList.contains('agr-menu-always')).toBe(true);
    grid.setGridOption('suppressMenuHide', false);
    expect(host.querySelector('.agr-root')!.classList.contains('agr-menu-always')).toBe(false);
  });

  it('column group header right-click opens the group menu (colGroupDef.mainMenuItems)', () => {
    make({ columnDefs: [{ headerName: 'Fruit', groupId: 'g', mainMenuItems: ['pinSubMenu', 'autoSizeThis'], children: [{ field: 'name' }, { field: 'qty' }] }] } as Partial<GridOptions<R>>);
    const gh = host.querySelector('.agr-header-group-cell, [data-group-id="g"]')!;
    rightClick(gh);
    expect(labels()).toEqual(['Pin column', 'Autosize this column']);
  });

  it('group pin items pin every leaf column', () => {
    make({ columnDefs: [{ headerName: 'Fruit', groupId: 'g', mainMenuItems: ['pinLeft'], children: [{ field: 'name' }, { field: 'qty' }] }] } as Partial<GridOptions<R>>);
    rightClick(host.querySelector('.agr-header-group-cell, [data-group-id="g"]')!);
    document.querySelector<HTMLButtonElement>('.agr-popup .agr-menu-item')!.click();
    expect(grid.getColumn('name')!.pinned).toBe('left');
    expect(grid.getColumn('qty')!.pinned).toBe('left');
  });
});
