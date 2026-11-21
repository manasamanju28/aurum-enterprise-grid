/** AG Grid Theming API parts (withPart, colour schemes, icon sets, icon overrides) and built-in renderer names. */
import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, themeQuartz, colorSchemeDark, colorSchemeDarkBlue, colorSchemeVariable, iconSetMaterial, iconSetQuartzLight, iconOverrides, createPart, type Grid } from '../src/index';

let grid: Grid<any> | null = null;
let host: HTMLElement;
afterEach(() => {
  grid?.destroy();
  grid = null;
  host?.remove();
  ModuleRegistry.unregisterAll();
});
const make = (o: Record<string, unknown>) => {
  host = document.createElement('div');
  document.body.append(host);
  grid = createGrid(host, { columnDefs: [{ field: 'a' }], rowData: [{ a: 1 }], ...o });
  return grid;
};

describe('theme parts', () => {
  it('colour schemes change the surfaces and keep the accent; parts of the same feature replace each other', () => {
    const t = themeQuartz.withParams({ accentColor: '#ff0066' }).withPart(colorSchemeDark);
    expect(t.tokens.scheme).toBe('dark');
    expect(t.tokens.accent).toBe('#ff0066');
    const blue = t.withPart(colorSchemeDarkBlue);
    expect(blue.parts.filter((p) => p.feature === 'colorScheme').length).toBe(1);
    expect(blue.tokens.bg).toBe('#1f2836');
    expect(blue.withoutPart('colorScheme').parts.length).toBe(0);
  });
  it("withParams(params, 'dark') picks the dark scheme, as AG Grid's mode argument does", () => {
    expect(themeQuartz.withParams({ accentColor: 'red' }, 'dark').tokens.scheme).toBe('dark');
  });
  it('icon sets, icon overrides and createPart CSS are added to the grid, scoped to its theme', () => {
    const t = themeQuartz.withPart(iconSetMaterial).withPart(iconOverrides({ type: 'image', icons: { filter: { url: 'https://example.com/f.svg' } } })).withPart(createPart({ feature: 'mine', css: '.agr-header-cell { letter-spacing: 1px; }' }));
    make({ theme: t });
    const style = host.querySelector<HTMLStyleElement>('style[data-agr-theme-parts]')!;
    expect(style.textContent).toContain(`[data-agr-theme="${t.name}"] .agr-header-cell { letter-spacing: 1px; }`);
    expect(style.textContent).toContain('stroke-width: 2.5');
    expect(style.textContent).toContain('url("https://example.com/f.svg")');
    expect(style.textContent).toContain('letter-spacing: 1px');
    expect(host.querySelector('.agr-root')!.getAttribute('data-agr-theme')).toBe(t.name);
    grid!.setTheme(themeQuartz.withPart(iconSetQuartzLight));
    expect(host.querySelector('style[data-agr-theme-parts]')!.textContent).toContain('stroke-width: 1.25');
    grid!.setTheme('light');
    expect(host.querySelector('style[data-agr-theme-parts]')).toBeNull();
  });
  it('colorSchemeVariable follows prefers-color-scheme or data-ag-theme-mode', () => {
    const css = themeQuartz.withPart(colorSchemeVariable).css;
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain('[data-ag-theme-mode="dark"]');
  });
});

describe('built-in renderer names', () => {
  it('agAnimateShowChangeCellRenderer shows the change since last time', () => {
    make({ columnDefs: [{ field: 'a', cellRenderer: 'agAnimateShowChangeCellRenderer' }], getRowId: () => 'r' });
    grid!.getRowNode('r')!.setDataValue('a', 5);
    const cell = host.querySelector('.agr-row [data-col-id="a"]')!;
    expect(cell.querySelector('.agr-value-change-delta-up')!.textContent).toBe('↑4');
    expect(cell.querySelector('.agr-value-change-value')!.textContent).toBe('5');
    grid!.getRowNode('r')!.setDataValue('a', 2);
    expect(host.querySelector('.agr-row [data-col-id="a"] .agr-value-change-delta-down')!.textContent).toBe('↓3');
  });
  it('agAnimateSlideCellRenderer slides the old value out', () => {
    make({ columnDefs: [{ field: 'a', cellRenderer: 'agAnimateSlideCellRenderer' }], getRowId: () => 'r' });
    grid!.getRowNode('r')!.setDataValue('a', 9);
    const cell = host.querySelector('.agr-row [data-col-id="a"]')!;
    expect(cell.querySelector('.agr-value-slide-out')!.textContent).toBe('1');
    expect(cell.querySelector('.agr-value-slide-current')!.textContent).toBe('9');
  });
  it('an unknown name still shows the value', () => {
    make({ columnDefs: [{ field: 'a', cellRenderer: 'agNoSuchRenderer' }] });
    expect(host.querySelector('.agr-row [data-col-id="a"]')!.textContent).toBe('1');
  });
});

describe('scopeCss', () => {
  it('prefixes selectors, replaces &, and scopes inside @media', async () => {
    const { scopeCss } = await import('../src/themes');
    expect(scopeCss('.a, .b:hover { color: red; } @media (min-width: 1px) { .c { x: y; } } :where(.m) & { z: 1 }', '[t]'))
      .toBe('[t] .a, [t] .b:hover { color: red; }\n@media (min-width: 1px) {\n[t] .c { x: y; }\n}\n:where(.m) [t] { z: 1 }');
  });
});
