import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

let host: HTMLDivElement;
let grid: Grid<{ a: number }>;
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

describe('custom tool panels', () => {
  it('shows your panel next to the built-in ones, keeps it alive, and destroys it with the grid', () => {
    const destroy = vi.fn();
    let created = 0;
    class Stats {
      el = document.createElement('div');
      init(p: { api: Grid<{ a: number }>; title: string }) {
        created++;
        this.el.className = 'stats-panel';
        this.el.textContent = `${p.title}: ${p.api.getDisplayedRowCount()} rows`;
      }
      getGui() { return this.el; }
      refresh() { return true; }
      destroy() { destroy(); }
    }
    grid = createGrid(host, {
      columnDefs: [{ field: 'a' }], rowData: [{ a: 1 }, { a: 2 }],
      sideBar: { toolPanels: ['columns', { id: 'stats', labelDefault: 'Stats', iconKey: 'chart', toolPanel: Stats, toolPanelParams: { title: 'Summary' } }] },
    });
    const tabs = [...host.querySelectorAll<HTMLElement>('.agr-side-tab')];
    expect(tabs.map((t) => t.dataset.panel)).toEqual(['columns', 'stats']);
    (grid as any).openToolPanel('stats');
    expect(host.querySelector('.stats-panel')!.textContent).toBe('Summary: 2 rows');
    expect((grid as any).getOpenedToolPanel()).toBe('stats');
    expect((grid as any).getToolPanelInstance('stats')).toBeInstanceOf(Stats);
    (grid as any).openToolPanel('columns');
    (grid as any).openToolPanel('stats');
    expect(created).toBe(1);
    grid.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
