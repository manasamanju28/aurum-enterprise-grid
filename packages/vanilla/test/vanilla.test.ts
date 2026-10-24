import { describe, it, expect } from 'vitest';
import { defineAGridElement, type AGridElement } from '../src/index';

describe('<a-grid> web component', () => {
  it('mounts from options, reflects attributes, re-dispatches events, destroys on removal', async () => {
    defineAGridElement();
    const el = document.createElement('a-grid') as AGridElement;
    el.setAttribute('theme', 'dark');
    el.options = { columnDefs: [{ field: 'x' }], rowData: [{ x: 'alpha' }, { x: 'beta' }] };
    const seen: string[] = [];
    el.addEventListener('agrid-filterChanged', () => seen.push('filter'));
    document.body.append(el);
    expect(el.api!.getDisplayedRowCount()).toBe(2);
    expect(el.api!.getTheme().name).toBe('dark');
    el.setAttribute('quick-filter', 'bet');
    expect(el.api!.getDisplayedRowCount()).toBe(1);
    expect(seen).toContain('filter');
    el.options = { ...el.options, rowData: [{ x: 'gamma' }] };
    const api = el.api!;
    el.remove();
    await Promise.resolve();
    expect(api.isDestroyed()).toBe(true);
  });
});
