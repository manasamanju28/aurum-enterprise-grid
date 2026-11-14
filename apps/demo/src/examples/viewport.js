import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';

registerEnterprise();

// Viewport row model (Enterprise): the server knows which rows are on screen and
// pushes changes for those rows only. Good for live prices, order books and monitors.
// Here a fake server holds 50,000 instruments and ticks the visible ones 4 times a second.
function createPriceServer(size = 50_000) {
  const prices = Array.from({ length: size }, (_, i) => 50 + ((i * 7919) % 500) / 3);
  let params = null;
  let range = [0, -1];
  const row = (i) => ({ symbol: `SYM${String(i).padStart(5, '0')}`, price: Math.round(prices[i] * 100) / 100, change: 0 });
  const send = (first, last, ticked) => {
    const data = {};
    for (let i = first; i <= last && i < size; i++) data[i] = ticked?.get(i) ?? row(i);
    params?.setRowData(data);
  };
  const timer = setInterval(() => {
    const [first, last] = range;
    const ticked = new Map();
    for (let i = first; i <= last && i < size; i++) {
      if (Math.random() > 0.3) continue;
      const before = prices[i];
      prices[i] = Math.max(1, before * (1 + (Math.random() - 0.5) / 50));
      ticked.set(i, { ...row(i), change: Math.round((prices[i] - before) * 100) / 100 });
    }
    const data = Object.fromEntries(ticked);
    if (ticked.size) params?.setRowData(data);
  }, 250);
  return {
    // The grid's side of the contract: init, setViewportRange, destroy.
    datasource: {
      init(p) { params = p; p.setRowCount(size); },
      setViewportRange(first, last) { range = [first, last]; send(first, last); },
      destroy() { clearInterval(timer); },
    },
  };
}

export default function example(container, { theme, log }) {
  const server = createPriceServer();
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowModelType: 'viewport',
    viewportDatasource: server.datasource,
    viewportRowModelPageSize: 10,
    viewportRowModelBufferSize: 10,
    enableCellChangeFlash: true,
    columnDefs: [
      { field: 'symbol' },
      { field: 'price', type: 'numericColumn', valueFormatter: (p) => (typeof p.value === 'number' ? p.value.toFixed(2) : '') },
      { field: 'change', type: 'numericColumn', cellClassRules: { 'num-pos': (p) => p.value > 0, 'num-neg': (p) => p.value < 0 } },
    ],
  });
  log?.('50,000 rows; only the ones on screen are sent and ticked.');
  return () => grid.destroy();
}
