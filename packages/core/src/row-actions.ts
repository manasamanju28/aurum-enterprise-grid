import { h, icon } from './utils.js';
import type { RowNode } from './row-node.js';
import type { GridApi } from './api.js';

export interface RowActionsOptions<T> {
  /** Show the Edit / Save / Cancel buttons (full-row editing). Default true. */
  edit?: boolean;
  /** Show Delete. Return false (or resolve false) from `confirmDelete` to keep the row. */
  delete?: boolean;
  confirmDelete?: (data: T, node: RowNode<T>) => boolean | Promise<boolean>;
  /** Called after a row was removed (e.g. to call your API). */
  onDeleted?: (data: T, node: RowNode<T>) => void;
}

/**
 * Cell renderer for an actions column:
 *   { colId: 'actions', headerName: '', cellRenderer: rowActionsRenderer({ delete: true }), pinned: 'right', width: 120, sortable: false, filter: false }
 * Shows Edit and Delete; while the row is being edited it shows Save and Cancel.
 */
export function rowActionsRenderer<T>(opts: RowActionsOptions<T> = {}) {
  return (p: { node: RowNode<T>; data?: T; api: GridApi<T> }): HTMLElement => {
    const wrap = h('div', { class: 'agr-row-actions', role: 'group', 'aria-label': p.api.t('rowActions', 'Row actions') });
    if (!p.data || p.node.group) return wrap;
    const api = p.api;
    const editing = api.isRowEditing(p.node);
    const btn = (name: string, label: string, cls: string, run: () => void) => {
      const b = h('button', { type: 'button', class: `agr-row-action ${cls}`, 'aria-label': label, title: label }, [icon(name, 14)]);
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        run();
      });
      return b;
    };
    const rowIndex = () => {
      let idx = -1;
      api.forEachNodeAfterFilterAndSort((n, i) => {
        if (n === p.node) idx = i;
      });
      return idx;
    };
    if (opts.edit !== false) {
      if (editing) {
        wrap.append(btn('check', api.t('saveRow', 'Save row'), 'agr-row-action-save', () => api.saveRowEdit()), btn('close', api.t('cancelEditing', 'Cancel editing'), '', () => api.cancelRowEdit()));
      } else {
        wrap.append(btn('edit', api.t('editRow', 'Edit row'), '', () => api.startEditingRow(rowIndex())));
      }
    }
    if (opts.delete && !editing) {
      wrap.append(btn('trash', api.t('deleteRow', 'Delete row'), 'agr-row-action-danger', async () => {
        const data = p.data as T;
        if (opts.confirmDelete && !(await opts.confirmDelete(data, p.node))) return;
        api.applyTransaction({ remove: [data] });
        opts.onDeleted?.(data, p.node);
      }));
    }
    return wrap;
  };
}
