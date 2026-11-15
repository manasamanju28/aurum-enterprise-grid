import { createGrid, LOCALE_DE, LOCALE_FR, LOCALE_ES, themeLight } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Every built-in word in another language, and a brand theme made with withParams().
// Change the language, then open a column menu, a filter or the status bar.
export default function example(container, { theme }) {
  const packs = { English: undefined, Deutsch: LOCALE_DE, 'Français': LOCALE_FR, 'Español': LOCALE_ES };
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;gap:8px;align-items:center;padding:0 0 8px;flex-wrap:wrap';
  const label = document.createElement('label');
  label.textContent = 'Language ';
  const select = document.createElement('select');
  select.className = 'agr-input';
  for (const name of Object.keys(packs)) select.append(new Option(name, name));
  label.append(select);
  const brand = document.createElement('button');
  brand.type = 'button';
  brand.className = 'agr-btn';
  brand.textContent = 'Brand theme';
  bar.append(label, brand);
  const host = document.createElement('div');
  host.style.height = 'calc(100% - 44px)';
  container.append(bar, host);
  const grid = createGrid(host, {
    theme,
    rowData: makeTrades(200, 2),
    autoSizeStrategy: { type: 'fitGridWidth' },
    statusBar: true,
    pagination: true,
    paginationPageSize: 50,
    quickAccessToolbar: true,
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade' },
      { field: 'desk', filter: 'multi' },
      { field: 'tradeDate', filter: 'date' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn' },
    ],
  });
  select.addEventListener('change', () => grid.setGridOption('localeText', packs[select.value]));
  let branded = false;
  brand.addEventListener('click', () => {
    branded = !branded;
    grid.setTheme(branded ? themeLight.withParams({ accentColor: '#0f766e', headerBackgroundColor: '#ecfdf5', headerTextColor: '#064e3b', spacing: 9 }, 'brand') : theme);
  });
  return () => grid.destroy();
}
