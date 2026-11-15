import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Your own components, written the AG Grid way (a class with init / getGui / destroy):
// a header with an icon, a "between" filter, a tooltip, status-bar panels and a "no rows" message.
class MoneyHeader {
  init(p) {
    this.el = document.createElement('div');
    this.el.style.cssText = 'display:flex;gap:4px;align-items:center;width:100%;justify-content:flex-end';
    const sort = document.createElement('button');
    sort.type = 'button';
    sort.className = 'agr-btn agr-btn-ghost';
    sort.textContent = `£ ${p.displayName}`;
    sort.addEventListener('click', () => p.progressSort());
    const filter = document.createElement('button');
    filter.type = 'button';
    filter.className = 'agr-btn agr-btn-ghost';
    filter.textContent = 'Range…';
    filter.setAttribute('aria-label', `Filter ${p.displayName} by range`);
    filter.addEventListener('click', () => p.showFilter(filter));
    this.el.append(sort, filter);
  }
  getGui() { return this.el; }
}

class BetweenFilter {
  init(p) {
    this.p = p;
    this.min = null;
    this.max = null;
    this.el = document.createElement('div');
    this.el.style.cssText = 'display:flex;gap:6px;padding:4px';
    const box = (label, set) => {
      const i = document.createElement('input');
      i.type = 'number';
      i.className = 'agr-input';
      i.placeholder = label;
      i.setAttribute('aria-label', label);
      i.addEventListener('input', () => { set(i.value === '' ? null : Number(i.value)); p.filterChangedCallback(); });
      return i;
    };
    this.minBox = box('Min', (v) => (this.min = v));
    this.maxBox = box('Max', (v) => (this.max = v));
    this.el.append(this.minBox, this.maxBox);
  }
  getGui() { return this.el; }
  isFilterActive() { return this.min != null || this.max != null; }
  doesFilterPass({ node }) {
    const v = this.p.getValue(node);
    return (this.min == null || v >= this.min) && (this.max == null || v <= this.max);
  }
  getModel() { return this.isFilterActive() ? { min: this.min, max: this.max } : null; }
  setModel(m) {
    this.min = m?.min ?? null;
    this.max = m?.max ?? null;
    this.minBox.value = this.min ?? '';
    this.maxBox.value = this.max ?? '';
  }
}

const tip = ({ data }) => {
  const el = document.createElement('div');
  el.style.padding = '6px 8px';
  el.textContent = `${data.trader} · ${data.instrument} · ${data.status}`;
  return el;
};

export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    rowData: makeTrades(300, 5),
    autoSizeStrategy: { type: 'fitGridWidth' },
    tooltipShowDelay: 300,
    noRowsOverlayComponent: () => {
      const el = document.createElement('p');
      el.textContent = 'Nothing between those amounts. Widen the P&L range.';
      return el;
    },
    statusBar: {
      statusPanels: [
        { statusPanel: 'agTotalAndFilteredRowCountComponent', align: 'left' },
        { statusPanel: 'agSelectedRowCountComponent', align: 'center' },
        { statusPanel: ({ api }) => {
          const el = document.createElement('span');
          const draw = () => {
            let s = 0;
            api.forEachNodeAfterFilterAndSort((n) => { s += n.data?.pnl ?? 0; });
            el.textContent = `P&L in view: ${Math.round(s).toLocaleString()}`;
          };
          draw();
          api.addEventListener('modelUpdated', draw);
          return el;
        }, align: 'right' },
      ],
    },
    rowSelection: 'multiple',
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade', tooltipComponent: tip },
      { field: 'desk' },
      { field: 'trader' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', headerComponent: MoneyHeader, filter: BetweenFilter, valueFormatter: (p) => Math.round(p.value).toLocaleString() },
    ],
    onFilterChanged: () => log(`Filter model: ${JSON.stringify(grid.getFilterModel())}`),
  });
  return () => grid.destroy();
}
