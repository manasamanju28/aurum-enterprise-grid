import {
  AfterViewInit, ApplicationRef, ChangeDetectionStrategy, Component, ElementRef, EnvironmentInjector, EventEmitter, Input, NgZone,
  OnChanges, OnDestroy, Output, PLATFORM_ID, SimpleChanges, inject,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { createGrid, type ColDef, type AnyColDef, type Grid, type GridOptions, type ThemeTokens } from '@aurum-grid/core';
import { registerAngularHost, unregisterAngularHost, withAngularHost } from './bridge';

/** Grid events re-emitted as Angular outputs. Anything else: use `(gridReady)` and `api.addEventListener`. */
const EVENTS = [
  'cellClicked', 'cellDoubleClicked', 'cellValueChanged', 'cellEditingStarted', 'cellEditingStopped', 'rowClicked',
  'selectionChanged', 'sortChanged', 'filterChanged', 'columnResized', 'columnMoved', 'rowGroupOpened', 'paginationChanged',
  'rowDataUpdated', 'modelUpdated', 'stateUpdated',
] as const;

/**
 * Aurum Grid as a standalone Angular component.
 *
 *   <aurum-grid-angular
 *     [columnDefs]="columnDefs" [rowData]="rows" rowSelection="multiple"
 *     [height]="480" (gridReady)="api = $event" (selectionChanged)="onSelect()" />
 *
 * Every grid option is available: common ones are inputs, and `[gridOptions]` takes any of the rest.
 * The grid runs outside Angular's zone (no change detection on every scroll or mouse move);
 * outputs are emitted inside it, so your handlers update the view as usual. Works with zone.js and
 * zoneless apps, and renders nothing on the server (SSR-safe).
 */
@Component({
  selector: 'aurum-grid-angular',
  standalone: true,
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'aurum-grid-angular',
    '[style.display]': '"block"',
    '[style.height]': 'cssHeight',
  },
})
export class AurumGridAngular<T = any> implements AfterViewInit, OnChanges, OnDestroy {
  /** Any grid option not exposed as its own input. Changes are applied with `updateGridOptions`. */
  @Input() gridOptions: GridOptions<T> = {};
  @Input() columnDefs?: AnyColDef<T>[];
  @Input() rowData?: T[] | null;
  @Input() defaultColDef?: ColDef<T>;
  @Input() rowSelection?: GridOptions<T>['rowSelection'];
  @Input() getRowId?: GridOptions<T>['getRowId'];
  @Input() theme?: string | ThemeTokens;
  @Input() ariaLabel?: string;
  @Input() pagination?: boolean;
  @Input() paginationPageSize?: number;
  @Input() quickFilterText?: string;
  @Input() enableCharts?: boolean;
  @Input() autoSizeStrategy?: GridOptions<T>['autoSizeStrategy'];
  /** Height of the grid: a number (px) or any CSS length. Default 400px. Ignored if you size the host with CSS. */
  @Input() height: number | string | null = 400;

  @Output() readonly gridReady = new EventEmitter<Grid<T>>();
  @Output() readonly cellClicked = new EventEmitter<any>();
  @Output() readonly cellDoubleClicked = new EventEmitter<any>();
  @Output() readonly cellValueChanged = new EventEmitter<any>();
  @Output() readonly cellEditingStarted = new EventEmitter<any>();
  @Output() readonly cellEditingStopped = new EventEmitter<any>();
  @Output() readonly rowClicked = new EventEmitter<any>();
  @Output() readonly selectionChanged = new EventEmitter<any>();
  @Output() readonly sortChanged = new EventEmitter<any>();
  @Output() readonly filterChanged = new EventEmitter<any>();
  @Output() readonly columnResized = new EventEmitter<any>();
  @Output() readonly columnMoved = new EventEmitter<any>();
  @Output() readonly rowGroupOpened = new EventEmitter<any>();
  @Output() readonly paginationChanged = new EventEmitter<any>();
  @Output() readonly rowDataUpdated = new EventEmitter<any>();
  @Output() readonly modelUpdated = new EventEmitter<any>();
  @Output() readonly stateUpdated = new EventEmitter<any>();

  /** The grid API, available from `(gridReady)` onwards. Same API as `createGrid()`. */
  api: Grid<T> | null = null;

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private readonly appRef = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private offs: Array<() => void> = [];

  get cssHeight(): string | null {
    if (this.height == null || this.height === '') return null;
    return typeof this.height === 'number' ? `${this.height}px` : this.height;
  }

  private collectOptions(): GridOptions<T> {
    const o: Record<string, unknown> = { ...this.gridOptions };
    for (const k of SHORTHAND) {
      const v = (this as unknown as Record<string, unknown>)[k];
      if (v !== undefined) o[k] = v;
    }
    return o as GridOptions<T>;
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    const el = this.host.nativeElement as HTMLElement;
    const host = { appRef: this.appRef, injector: this.injector, zone: this.zone };
    this.api = this.zone.runOutsideAngular(() => withAngularHost(host, () => createGrid<T>(el, this.collectOptions())));
    registerAngularHost(this.api, host);
    for (const name of EVENTS) {
      const emitter = (this as unknown as Record<string, EventEmitter<unknown>>)[name];
      this.offs.push(this.api.addEventListener(name as never, (e: unknown) => {
        if (emitter.observed) this.zone.run(() => emitter.emit(e));
      }));
    }
    const api = this.api;
    this.zone.run(() => this.gridReady.emit(api));
  }

  ngOnChanges(changes: SimpleChanges): void {
    const api = this.api;
    if (!api) return;
    const patch: Record<string, unknown> = {};
    for (const [key, change] of Object.entries(changes)) {
      if (key === 'height') continue;
      if (key === 'gridOptions') Object.assign(patch, change.currentValue ?? {});
      else patch[key] = change.currentValue;
    }
    if (Object.keys(patch).length) this.zone.runOutsideAngular(() => api.updateGridOptions(patch as Partial<GridOptions<T>>));
  }

  ngOnDestroy(): void {
    this.offs.forEach((off) => off());
    this.offs = [];
    if (this.api) {
      unregisterAngularHost(this.api);
      this.api.destroy();
      this.api = null;
    }
  }
}

const SHORTHAND = ['columnDefs', 'rowData', 'defaultColDef', 'rowSelection', 'getRowId', 'theme', 'ariaLabel', 'pagination', 'paginationPageSize', 'quickFilterText', 'enableCharts', 'autoSizeStrategy'] as const;
