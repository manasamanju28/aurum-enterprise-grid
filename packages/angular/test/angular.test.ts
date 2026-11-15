/**
 * Tests the BUILT package (dist/fesm2022, the file npm users get) inside a real Angular app.
 * The library is compiled with the Angular 20 toolchain in partial mode; Angular's JIT linker runs it here,
 * just as an application's build would.
 */
import '@angular/compiler';
import 'zone.js';
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Injectable, Input, Output, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { BrowserDynamicTestingModule, platformBrowserDynamicTesting } from '@angular/platform-browser-dynamic/testing';
import { AurumGridAngular, angularCellRenderer, angularCellEditor, angularComponent, angularFilter } from '../dist/fesm2022/aurum-grid-angular.mjs';
import type { Grid, CellRendererParams, ICellEditorParams } from '@aurum-grid/core';

interface Row { id: string; desk: string; pnl: number; note?: string }
const ROWS: Row[] = [
  { id: 'T1', desk: 'FX', pnl: 100, note: 'a' },
  { id: 'T2', desk: 'Rates', pnl: -50, note: 'b' },
  { id: 'T3', desk: 'FX', pnl: 25, note: 'c' },
];

/** A service, to prove dependency injection works inside cell components. */
@Injectable({ providedIn: 'root' })
class Formatter {
  money(v: unknown) { return `£${v}`; }
}

@Component({ standalone: true, template: `<b class="badge">{{ fmt.money(params.value) }}</b>` })
class MoneyCell {
  @Input() params!: CellRendererParams;
  fmt = inject(Formatter);
}

@Component({
  standalone: true,
  template: `<input class="note-input" [value]="value ?? ''" (input)="valueChange.emit($any($event.target).value)" autofocus>
    <button class="save" type="button" (click)="params.stopEditing()">Save</button>`,
})
class NoteEditor {
  @Input() params!: ICellEditorParams;
  @Input() value: unknown;
  @Output() valueChange = new EventEmitter<unknown>();
}

@Component({ standalone: true, template: `<span class="ng-head">{{ params.displayName }} ({{ fmt.money(1) }})</span>` })
class DeskHeader {
  @Input() params!: { displayName: string };
  fmt = inject(Formatter);
}

@Component({ standalone: true, template: `<input class="ng-min" [value]="model ?? ''" (input)="modelChange.emit($any($event.target).value === '' ? null : +$any($event.target).value)">` })
class MinFilter {
  @Input() params: unknown;
  @Input() model: number | null = null;
  @Output() modelChange = new EventEmitter<number | null>();
}

@Component({
  standalone: true,
  imports: [AurumGridAngular],
  // The test changes fields directly, so the host must be checked every time (Angular 22 defaults to OnPush).
  changeDetection: ChangeDetectionStrategy.Default,
  template: `<aurum-grid-angular [columnDefs]="cols" [rowData]="rows" [getRowId]="rowId" rowSelection="multiple"
    [height]="height" ariaLabel="Trades" [gridOptions]="{ quickFilterText: quick }"
    (gridReady)="api = $event" (selectionChanged)="selections = selections + 1" (cellValueChanged)="changes.push($event.newValue)" />`,
})
class Host {
  api: Grid<Row> | null = null;
  rows: Row[] = ROWS.map((r) => ({ ...r }));
  height: number | string = 300;
  quick = '';
  selections = 0;
  changes: unknown[] = [];
  rowId = ({ data }: { data: Row }) => data.id;
  cols = [
    { field: 'id', checkboxSelection: true },
    { field: 'desk', headerComponent: angularComponent(DeskHeader) },
    { field: 'pnl', cellRenderer: angularCellRenderer(MoneyCell), filter: angularFilter(MinFilter, { doesFilterPass: ({ model, value }: { model: number; value: unknown }) => Number(value) >= model }) },
    { field: 'note', editable: true, cellEditor: angularCellEditor(NoteEditor, { popup: true }) },
  ];
}

beforeAll(() => {
  TestBed.initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting());
});

let fixture: ComponentFixture<Host> | null = null;
async function mount() {
  await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
  fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}
const root = () => fixture!.nativeElement as HTMLElement;
const tick = () => new Promise((r) => setTimeout(r, 0));
/** After changing the host's fields directly: mark it for checking (needed without zone.js, the Angular 21+ default), then refresh. */
const refresh = (f: ComponentFixture<Host>) => {
  f.componentRef.injector.get(ChangeDetectorRef).markForCheck();
  f.detectChanges();
};

afterEach(() => {
  fixture?.destroy();
  fixture = null;
  TestBed.resetTestingModule();
  document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
});

describe('<aurum-grid-angular> (built package)', () => {
  it('renders the grid, emits gridReady with the API, and sizes the host', async () => {
    const f = await mount();
    expect(f.componentInstance.api).toBeTruthy();
    expect(f.componentInstance.api!.getDisplayedRowCount()).toBe(3);
    const host = root().querySelector<HTMLElement>('aurum-grid-angular')!;
    expect(host.style.height).toBe('300px');
    expect(host.querySelector('[role="grid"]')!.getAttribute('aria-label')).toBe('Trades');
  });

  it('input changes update the grid: rowData, gridOptions and height', async () => {
    const f = await mount();
    f.componentInstance.rows = [...ROWS, { id: 'T4', desk: 'Credit', pnl: 1 }];
    f.componentInstance.quick = 'Rates';
    f.componentInstance.height = '50vh';
    refresh(f);
    expect(f.componentInstance.api!.getDisplayedRowCount()).toBe(1); // quick filter "Rates"
    f.componentInstance.quick = '';
    refresh(f);
    expect(f.componentInstance.api!.getDisplayedRowCount()).toBe(4);
    expect(root().querySelector<HTMLElement>('aurum-grid-angular')!.style.height).toBe('50vh');
  });

  it('grid events arrive as Angular outputs', async () => {
    const f = await mount();
    const api = f.componentInstance.api!;
    api.setNodesSelected({ nodes: [api.getRowNode('T1')!], newValue: true });
    expect(f.componentInstance.selections).toBe(1);
    api.setCellValue(api.getRowNode('T2')!, 'note', 'checked', 'edit');
    expect(f.componentInstance.changes).toEqual(['checked']);
  });

  it('Angular cell renderers render with dependency injection, and update in place', async () => {
    const f = await mount();
    await tick();
    const badge = () => root().querySelector('.agr-row[data-row-id="T1"] .agr-cell[data-col-id="pnl"] .badge');
    expect(badge()?.textContent).toBe('£100');
    const api = f.componentInstance.api!;
    api.setCellValue(api.getRowNode('T1')!, 'pnl', 999, 'edit');
    await tick();
    expect(badge()?.textContent).toBe('£999');
  });

  it('Angular cell editors: a popup form edits and saves the value', async () => {
    const f = await mount();
    const api = f.componentInstance.api!;
    api.startEditingCell({ rowIndex: 1, colKey: 'note' });
    await tick();
    const input = document.querySelector<HTMLInputElement>('.agr-editor-popup .note-input')!;
    expect(input).toBeTruthy();
    expect(input.value).toBe('b');
    input.value = 'reviewed';
    input.dispatchEvent(new Event('input'));
    document.querySelector<HTMLButtonElement>('.agr-editor-popup .save')!.click();
    await tick();
    expect(api.getRowNode('T2')!.data!.note).toBe('reviewed');
    expect(document.querySelector('.agr-editor-popup')).toBeNull();
  });

  it('destroying the component destroys the grid and its cell components', async () => {
    const f = await mount();
    await tick();
    expect(root().querySelectorAll('.badge').length).toBeGreaterThan(0);
    f.destroy();
    fixture = null;
    expect(document.querySelectorAll('.agr-root').length).toBe(0);
  });

  it('angularComponent renders headers with DI; angularFilter filters rows and shows its model', async () => {
    const f = await mount();
    await tick();
    expect(root().querySelector('.ng-head')?.textContent).toBe('Desk (£1)');
    const api = f.componentInstance.api!;
    api.setFilterModel({ pnl: 30 } as never);
    expect(api.getDisplayedRowCount()).toBe(1);
    api.openFilterPopup('pnl');
    await tick();
    const input = document.querySelector<HTMLInputElement>('.agr-filter-custom .ng-min')!;
    expect(input.value).toBe('30');
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(api.getDisplayedRowCount()).toBe(3);
  });

  it('cell components used without <aurum-grid-angular> fail with a clear message', () => {
    const r = angularCellRenderer(MoneyCell);
    expect(() => r({ api: {} } as never)).toThrow(/needs the grid to be created with <aurum-grid-angular>/);
  });
});
