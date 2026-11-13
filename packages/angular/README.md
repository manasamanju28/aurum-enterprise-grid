# @aurum-grid/angular

Aurum Grid for **Angular 20, 21 and 22**: a standalone component, plus Angular components as cell renderers and cell editors (including whole forms in a popup).

```bash
npm install @aurum-grid/angular @aurum-grid/core
```

Add the styles once, for example in `angular.json` → `styles`:

```json
"styles": ["node_modules/@aurum-grid/core/dist/styles.css", "src/styles.css"]
```

## Use it

```ts
import { Component } from '@angular/core';
import { AurumGridAngular, type ColDef, type Grid } from '@aurum-grid/angular';

interface Trade { id: string; desk: string; pnl: number }

@Component({
  selector: 'app-trades',
  standalone: true,
  imports: [AurumGridAngular],
  template: `
    <aurum-grid-angular
      [columnDefs]="columns" [rowData]="trades" rowSelection="multiple"
      [height]="480" ariaLabel="Trades"
      (gridReady)="api = $event" (selectionChanged)="selected = api?.getSelectedRows().length ?? 0" />
    <p>{{ selected }} selected</p>`,
})
export class TradesComponent {
  api: Grid<Trade> | null = null;
  selected = 0;
  trades: Trade[] = [{ id: 'T1', desk: 'FX', pnl: 1200 }, { id: 'T2', desk: 'Rates', pnl: -300 }];
  columns: ColDef<Trade>[] = [
    { field: 'id', checkboxSelection: true },
    { field: 'desk', filter: 'set' },
    { field: 'pnl', headerName: 'P&L', type: 'numericColumn' },
  ];
}
```

- Common options are inputs: `columnDefs`, `rowData`, `defaultColDef`, `rowSelection`, `getRowId`, `theme`, `ariaLabel`, `pagination`, `paginationPageSize`, `quickFilterText`, `enableCharts`, `autoSizeStrategy`, `height`.
- Every other option goes in `[gridOptions]`.
- Events are outputs: `gridReady`, `cellClicked`, `cellValueChanged`, `selectionChanged`, `sortChanged`, `filterChanged`, `rowClicked` and more. For any other event, use `api.addEventListener()`.
- The grid runs outside Angular's zone, so scrolling doesn't trigger change detection; outputs run inside it. Works with zone.js and zoneless apps, and renders nothing during server-side rendering.

## Angular components in cells

```ts
import { Component, Input } from '@angular/core';
import { angularCellRenderer, type CellRendererParams } from '@aurum-grid/angular';

@Component({ standalone: true, template: `<span class="badge">{{ params.value }}</span>` })
export class StatusBadge { @Input() params!: CellRendererParams; }

columns = [{ field: 'status', cellRenderer: angularCellRenderer(StatusBadge) }];
```

## Forms as cell editors

```ts
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { angularCellEditor, type ICellEditorParams } from '@aurum-grid/angular';

@Component({
  standalone: true,
  imports: [FormsModule],
  template: `
    <label>Note <input [ngModel]="value" (ngModelChange)="valueChange.emit($event)" autofocus></label>
    <button type="button" (click)="params.stopEditing()">Save</button>
    <button type="button" (click)="params.stopEditing(true)">Cancel</button>`,
})
export class NoteEditor {
  @Input() params!: ICellEditorParams;
  @Input() value: unknown;
  @Output() valueChange = new EventEmitter<unknown>();
}

columns = [{ field: 'note', editable: true, cellEditor: angularCellEditor(NoteEditor, { popup: true }) }];
```

Tab moves between the form's fields, Enter saves, Escape cancels, and the column's validation runs before the value is saved. Dependency injection works inside these components as usual.

**Why Angular 20 and later?** Those are the versions that still get security fixes. Angular 19 and earlier have published, unpatched XSS and token-leak advisories, so a bank shouldn't be running them.

**Aurum Grid Community** — free and open source under the MIT licence. Grouping, pivoting, the server-side row model, Excel and more are in [Aurum Grid Enterprise](https://www.npmjs.com/package/@aurum-grid/enterprise) (30-day free trial, then $200 per developer per year).
