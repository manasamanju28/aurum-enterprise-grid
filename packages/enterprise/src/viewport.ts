/*
 * Aurum Grid Enterprise: viewport row model. Licensed under the Aurum Grid Enterprise licence.
 *
 * AG Grid compatible `rowModelType: 'viewport'`. The server knows every row; the grid tells it which
 * rows are on screen (setViewportRange) and the server pushes data for just those rows, again and
 * again as it changes (setRowData). Typical use: live prices for thousands of instruments.
 */
import { RowNode, type GridModule, type IViewportDatasource, type LazyRowModel, type ViewportHost } from '@aurum-grid/core';

export class ViewportRowModel<T = any> implements LazyRowModel<T> {
  private rowCount = 0;
  private nodes = new Map<number, RowNode<T>>();
  private range: [number, number] | null = null;
  /** Lowest and highest index the grid asked for in the current render pass. */
  private seen: [number, number] | null = null;
  private pending = false;
  private destroyed = false;
  private ds: IViewportDatasource<T> | undefined;

  constructor(private host: ViewportHost<T>) {
    this.ds = host.options.viewportDatasource;
    this.ds?.init({
      setRowCount: (count) => {
        if (this.destroyed) return;
        const n = Math.max(0, Math.floor(count));
        if (n === this.rowCount) return;
        this.rowCount = n;
        for (const k of [...this.nodes.keys()]) if (k >= n) this.nodes.delete(k);
        this.host.onChanged({ flash: false, countChanged: true });
      },
      setRowData: (rowData) => {
        if (this.destroyed) return;
        for (const [k, data] of Object.entries(rowData)) {
          const i = Number(k);
          if (!Number.isInteger(i) || i < 0 || i >= this.rowCount) continue;
          const node = this.nodeAt(i);
          node.data = data;
          node.stub = false;
        }
        this.host.onChanged({ flash: true, countChanged: false });
      },
      getRow: (i) => this.nodeAt(i),
    });
  }

  private nodeAt(i: number): RowNode<T> {
    let n = this.nodes.get(i);
    if (!n) {
      n = new RowNode<T>(`vp_${i}`);
      n.stub = true;
      n.level = 0;
      n.sourceIndex = i;
      this.nodes.set(i, n);
    }
    return n;
  }

  getRowCount(): number {
    return this.rowCount;
  }

  isLastRowKnown(): boolean {
    return true;
  }

  getRow(index: number): RowNode<T> {
    const n = this.nodeAt(index);
    n.rowIndex = index;
    this.seen = this.seen ? [Math.min(this.seen[0], index), Math.max(this.seen[1], index)] : [index, index];
    if (!this.pending) {
      this.pending = true;
      // After the render pass that asked for rows, tell the server the new range once.
      queueMicrotask(() => this.flushRange());
    }
    return n;
  }

  private flushRange(): void {
    this.pending = false;
    if (this.destroyed || !this.seen || !this.rowCount) return;
    const page = Math.max(1, this.host.options.viewportRowModelPageSize ?? 5);
    const buffer = Math.max(0, this.host.options.viewportRowModelBufferSize ?? 5);
    const first = Math.max(0, Math.floor((this.seen[0] - buffer) / page) * page);
    const last = Math.min(this.rowCount - 1, Math.ceil((this.seen[1] + buffer + 1) / page) * page - 1);
    this.seen = null;
    if (this.range && this.range[0] === first && this.range[1] === last) return;
    this.range = [first, last];
    // Forget rows far from the screen so memory stays flat however far people scroll.
    for (const k of [...this.nodes.keys()]) if (k < first - page * 10 || k > last + page * 10) this.nodes.delete(k);
    this.ds?.setViewportRange(first, last);
  }

  getLoadedNodes(): RowNode<T>[] {
    return [...this.nodes.entries()].sort((a, b) => a[0] - b[0]).map(([, n]) => n).filter((n) => !n.stub);
  }

  getBlockStates(): Record<number, string> {
    return this.range ? { [this.range[0]]: `viewport ${this.range[0]}–${this.range[1]}` } : {};
  }

  /** Viewport rows come from the server; there is nothing to purge. Ask for the range again. */
  purge(): void {
    this.range = null;
  }

  refresh(): void {
    this.range = null;
  }

  destroy(): void {
    this.destroyed = true;
    this.ds?.destroy?.();
  }
}

/** `rowModelType: 'viewport'`. */
export const ViewportRowModelModule: GridModule = {
  name: 'ViewportRowModel',
  provides: { viewportRowModel: <T>(host: ViewportHost<T>) => new ViewportRowModel<T>(host) },
  install() {},
};
