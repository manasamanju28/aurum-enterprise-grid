import { describe, it, expect, vi } from 'vitest';
import { buildMenu, clampToViewport } from '../src/index';

const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

describe('menus', () => {
  it('renders aligned rows with lead, label, shortcut and arrow columns', () => {
    const host = document.createElement('div');
    document.body.append(host);
    host.append(buildMenu([{ name: 'Copy', shortcut: 'Ctrl+C', icon: 'copy' }, { name: '', separator: true }, { name: 'More', subMenu: [{ name: 'A' }] }], () => {}));
    const rows = host.querySelectorAll('.agr-menu-item');
    expect(rows.length).toBe(2);
    rows.forEach((r) => expect(r.children.length).toBe(4));
    expect(host.querySelector('[role="separator"]')).toBeTruthy();
    expect(rows[1].getAttribute('aria-haspopup')).toBe('menu');
    host.remove();
  });

  it('opens a flyout beside its parent, navigates by keyboard, and closes with Escape/ArrowLeft', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const act = vi.fn();
    const done = vi.fn();
    host.append(buildMenu([
      { name: 'Copy' },
      { name: 'Export', subMenu: [{ name: 'CSV', action: act }, { name: 'Deep', subMenu: [{ name: 'Leaf' }] }] },
    ], done));
    const exportRow = [...host.querySelectorAll<HTMLButtonElement>('.agr-menu-item')].find((b) => b.textContent!.includes('Export'))!;
    exportRow.focus();
    key(exportRow, 'ArrowRight');
    const flyout = host.querySelector('.agr-menu-flyout')!;
    expect(flyout).toBeTruthy();
    expect(exportRow.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement!.textContent).toContain('CSV');
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement!.textContent).toContain('Deep');
    key(document.activeElement!, 'Enter');
    expect(host.querySelectorAll('.agr-menu-flyout').length).toBe(2);
    key(document.activeElement!, 'Escape');
    expect(host.querySelectorAll('.agr-menu-flyout').length).toBe(1);
    expect(document.activeElement!.textContent).toContain('Deep');
    key(document.activeElement!, 'ArrowLeft');
    expect(host.querySelector('.agr-menu-flyout')).toBeNull();
    expect(document.activeElement).toBe(exportRow);
    // click path through the flyout runs the action and closes the root
    exportRow.click();
    host.querySelector<HTMLButtonElement>('.agr-menu-flyout .agr-menu-item')!.click();
    expect(act).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('clamps boxes inside the viewport', () => {
    expect(clampToViewport(-50, -10, 200, 100)).toEqual({ x: 8, y: 8 });
    const p = clampToViewport(5000, 5000, 200, 100);
    expect(p.x).toBe(innerWidth - 208);
    expect(p.y).toBe(innerHeight - 108);
  });
});
