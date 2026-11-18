import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createGrid, translate, LOCALE_EN, LOCALE_DE, LOCALE_FR, LOCALE_ES, type Grid } from '../src/index';
// @ts-expect-error -- plain .mjs build script
import { build } from '../../../scripts/gen-locale.mjs';

const placeholders = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join(',');

describe('locale tables', () => {
  it('LOCALE_EN lists every built-in string (run node scripts/gen-locale.mjs after adding text)', () => {
    const onDisk = readFileSync(resolve(__dirname, '../src/locale-en.ts'), 'utf8');
    expect(onDisk).toBe(build());
    expect(Object.keys(LOCALE_EN).length).toBeGreaterThan(300);
  });
  for (const [name, pack] of Object.entries({ LOCALE_DE, LOCALE_FR, LOCALE_ES })) {
    it(`${name} translates every key and keeps the {0} placeholders`, () => {
      expect(Object.keys(pack).sort()).toEqual(Object.keys(LOCALE_EN).sort());
      for (const [k, v] of Object.entries(pack)) {
        expect(v, `${name}.${k}`).toBeTruthy();
        expect(placeholders(v), `${name}.${k}`).toBe(placeholders(LOCALE_EN[k]));
      }
    });
  }
  it('translate(): getLocaleText, then localeText, then the default; fills placeholders', () => {
    expect(translate({}, 'pageOf', 'Page {0} of {1}', [2, 9])).toBe('Page 2 of 9');
    expect(translate({ localeText: { pageOf: 'Seite {0} von {1}' } }, 'pageOf', 'Page {0} of {1}', [2, 9])).toBe('Seite 2 von 9');
    expect(translate({ localeText: { pageOf: 'X' }, getLocaleText: ({ key, defaultValue }) => (key === 'pageOf' ? `[${defaultValue}]` : defaultValue) }, 'pageOf', 'Page {0} of {1}', [1, 2])).toBe('[X]');
    expect(translate({ getLocaleText: () => { throw new Error('boom'); } }, 'k', 'fallback')).toBe('fallback');
    expect(translate({}, 'n', '{0} rows', [1234])).toBe(`${(1234).toLocaleString()} rows`);
  });
});

describe('a grid in German', () => {
  let grid: Grid<{ name: string; qty: number }>;
  let host: HTMLDivElement;
  afterEach(() => {
    grid?.destroy();
    host?.remove();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  });
  it('menus, filters, status bar, pagination and overlays use the locale', () => {
    host = document.createElement('div');
    document.body.append(host);
    grid = createGrid(host, {
      localeText: LOCALE_DE,
      columnDefs: [{ field: 'name' }, { field: 'qty', type: 'numericColumn' }],
      rowData: [{ name: 'A', qty: 1 }, { name: 'B', qty: 2 }],
      statusBar: true, pagination: true, paginationPageSize: 20,
    });
    expect(host.querySelector('.agr-status-bar')!.textContent).toContain('Zeilen: 2');
    expect(host.querySelector('.agr-paging-page')!.getAttribute('title')).toBe('Seite 1 von 1');
    expect(host.querySelector('.agr-paging-page')!.textContent).toContain('von 1');
    expect(host.querySelector('.agr-header-menu-btn')!.getAttribute('aria-label')).toBe('Spaltenmenü für Name');
    grid.openColumnMenu(grid.getColumn('name')!, host);
    expect(document.body.textContent).toContain('Aufsteigend sortieren');
    expect(document.body.textContent).toContain('Spalte ausblenden');
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
    grid.openFilterPopup('name');
    expect(document.querySelector<HTMLInputElement>('.agr-filter-panel input[type="search"]')!.placeholder).toBe('Werte durchsuchen');
    expect(document.body.textContent).toContain('(Alle auswählen)');
    grid.setColumnFilterModel('name', { filterType: 'text', type: 'equals', filter: 'zzz' });
    expect(host.querySelector('.agr-overlay')!.textContent).toContain('Keine Zeilen entsprechen den Filtern');
  });
  it('getLocaleText can translate on the fly', () => {
    host = document.createElement('div');
    document.body.append(host);
    grid = createGrid(host, {
      getLocaleText: ({ key, defaultValue }) => (key === 'noRowsToShow' ? 'Rien à afficher' : defaultValue),
      columnDefs: [{ field: 'name' }], rowData: [],
    });
    expect(host.querySelector('.agr-overlay')!.textContent).toBe('Rien à afficher');
  });
});
