import { h, icon, evaluateSimpleFilter, filterKindFor, type Column, type Grid, type GridModule, type RowNode, type SimpleFilterModel } from '@aurum-grid/core';

export type AdvancedOp =
  | 'contains' | 'notContains' | 'equals' | 'notEqual' | 'startsWith' | 'endsWith'
  | 'greaterThan' | 'greaterThanOrEqual' | 'lessThan' | 'lessThanOrEqual' | 'blank' | 'notBlank' | 'true' | 'false';

export interface AdvancedCondition {
  type: 'condition';
  colId: string;
  op: AdvancedOp;
  value?: string | number;
}

export interface AdvancedJoin {
  type: 'join';
  op: 'AND' | 'OR';
  conditions: Array<AdvancedCondition | AdvancedJoin>;
}

export type AdvancedFilterModel = AdvancedCondition | AdvancedJoin;

const OP_TEXT: Record<AdvancedOp, string> = {
  contains: 'contains', notContains: 'does not contain', equals: '=', notEqual: '≠', startsWith: 'starts with',
  endsWith: 'ends with', greaterThan: '>', greaterThanOrEqual: '≥', lessThan: '<', lessThanOrEqual: '≤', blank: 'is blank', notBlank: 'is not blank',
  true: 'is true', false: 'is false',
};
const NO_VALUE = new Set<AdvancedOp>(['blank', 'notBlank', 'true', 'false']);
const BOOL_OPS: AdvancedOp[] = ['true', 'false', 'blank', 'notBlank'];
const TEXT_OPS: AdvancedOp[] = ['contains', 'notContains', 'equals', 'notEqual', 'startsWith', 'endsWith', 'blank', 'notBlank'];
const NUM_OPS: AdvancedOp[] = ['equals', 'notEqual', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'blank', 'notBlank'];

export function describeAdvancedFilter(model: AdvancedFilterModel | null, headerOf: (colId: string) => string = (c) => c): string {
  if (!model) return '';
  if (model.type === 'condition') {
    const v = NO_VALUE.has(model.op) ? '' : typeof model.value === 'number' ? ` ${model.value}` : ` "${model.value ?? ''}"`;
    return `[${headerOf(model.colId)}] ${OP_TEXT[model.op]}${v}`;
  }
  const parts = model.conditions.map((c) => (c.type === 'join' && c.conditions.length > 1 ? `(${describeAdvancedFilter(c, headerOf)})` : describeAdvancedFilter(c, headerOf)));
  return parts.filter(Boolean).join(` ${model.op} `);
}

export function evaluateAdvancedFilter(
  model: AdvancedFilterModel,
  getValue: (colId: string) => unknown,
  getText: (colId: string) => string,
  isNumber: (colId: string) => boolean,
  isDate: (colId: string) => boolean = () => false,
): boolean {
  if (model.type === 'join') {
    if (!model.conditions.length) return true;
    return model.op === 'AND'
      ? model.conditions.every((c) => evaluateAdvancedFilter(c, getValue, getText, isNumber, isDate))
      : model.conditions.some((c) => evaluateAdvancedFilter(c, getValue, getText, isNumber, isDate));
  }
  if (model.op === 'true' || model.op === 'false') {
    const v = getValue(model.colId);
    const b = typeof v === 'string' ? v.toLowerCase() === 'true' : v === true;
    return model.op === 'true' ? b : v != null && v !== '' && !b;
  }
  if (isDate(model.colId)) {
    const simple: SimpleFilterModel = { filterType: 'date', type: model.op as never, dateFrom: model.value == null ? undefined : String(model.value) };
    return evaluateSimpleFilter(simple, getValue(model.colId));
  }
  const numeric = isNumber(model.colId);
  const simple: SimpleFilterModel = numeric
    ? { filterType: 'number', type: model.op as never, filter: model.value === '' || model.value == null ? undefined : Number(model.value) }
    : { filterType: 'text', type: model.op as never, filter: model.value == null ? '' : String(model.value) };
  return evaluateSimpleFilter(simple, getValue(model.colId), numeric ? undefined : getText(model.colId));
}

/** AG Grid's advanced filter model shape ({ filterType, colId, type, filter } / { filterType: 'join', type, conditions }). */
export interface AgAdvancedFilterModel {
  filterType: string;
  colId?: string;
  type: string;
  filter?: string | number | null;
  conditions?: AgAdvancedFilterModel[];
}

/** Accept this grid's model or AG Grid's, and return this grid's. */
export function normalizeAdvancedFilterModel(m: AdvancedFilterModel | AgAdvancedFilterModel | null | undefined): AdvancedFilterModel | null {
  if (!m) return null;
  if ((m as AdvancedFilterModel).type === 'condition' || (m as AdvancedFilterModel).type === 'join' && !('filterType' in m)) return m as AdvancedFilterModel;
  const ag = m as AgAdvancedFilterModel;
  if (ag.filterType === 'join') {
    return { type: 'join', op: ag.type === 'OR' ? 'OR' : 'AND', conditions: (ag.conditions ?? []).map((c) => normalizeAdvancedFilterModel(c)).filter((c): c is AdvancedFilterModel => !!c) };
  }
  const op = (ag.type === 'true' || ag.type === 'false' ? ag.type : ag.type) as AdvancedOp;
  const value = ag.filter == null ? undefined : ag.filterType === 'number' ? Number(ag.filter) : ag.filter;
  return { type: 'condition', colId: ag.colId ?? '', op, ...(value === undefined ? {} : { value }) };
}

/** The ops the text of an expression can use (AG Grid's words and this grid's symbols). */
const PARSE_OPS: Array<[string, AdvancedOp]> = ([
  ['does not contain', 'notContains'], ['not contains', 'notContains'], ['contains', 'contains'],
  ['begins with', 'startsWith'], ['starts with', 'startsWith'], ['ends with', 'endsWith'],
  ['is not blank', 'notBlank'], ['is blank', 'blank'], ['is true', 'true'], ['is false', 'false'],
  ['>=', 'greaterThanOrEqual'], ['≥', 'greaterThanOrEqual'], ['<=', 'lessThanOrEqual'], ['≤', 'lessThanOrEqual'],
  ['!=', 'notEqual'], ['<>', 'notEqual'], ['≠', 'notEqual'], ['=', 'equals'], ['>', 'greaterThan'], ['<', 'lessThan'],
] as Array<[string, AdvancedOp]>).sort((a, b) => b[0].length - a[0].length);

/**
 * Parse an expression such as `[Region] = "EMEA" AND ([P&L] > 50 OR [Desk] contains "Rat")`.
 * Column names in brackets are header names (or column ids). AND binds tighter than OR.
 * Throws an Error with a message when the text can't be read.
 */
export function parseAdvancedFilter(text: string, colIdOf: (name: string) => string | undefined, isNumber: (colId: string) => boolean = () => false): AdvancedFilterModel | null {
  let i = 0;
  const src = text;
  const ws = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const fail = (msg: string): never => {
    throw new Error(`${msg} (at ${i + 1})`);
  };
  const word = (w: string) => {
    ws();
    if (src.slice(i, i + w.length).toUpperCase() === w && !/\w/.test(src[i + w.length] ?? '')) {
      i += w.length;
      return true;
    }
    return false;
  };
  const condition = (): AdvancedFilterModel => {
    ws();
    if (src[i] === '(') {
      i++;
      const inner = orExpr();
      ws();
      if (src[i] !== ')') fail('Missing )');
      i++;
      return inner;
    }
    if (src[i] !== '[') fail('Expected a column in [brackets]');
    const end = src.indexOf(']', i);
    if (end < 0) fail('Missing ]');
    const name = src.slice(i + 1, end).trim();
    i = end + 1;
    const colId = colIdOf(name);
    if (!colId) fail(`Unknown column "${name}"`);
    ws();
    const lower = src.slice(i).toLowerCase();
    const found = PARSE_OPS.find(([t]) => lower.startsWith(t));
    if (!found) fail('Expected an operator');
    i += found![0].length;
    const op = found![1];
    if (NO_VALUE.has(op)) return { type: 'condition', colId: colId!, op };
    ws();
    let value: string | number;
    if (src[i] === '"' || src[i] === "'") {
      const q = src[i++];
      let out = '';
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < src.length) i++;
        out += src[i++];
      }
      if (src[i] !== q) fail('Missing closing quote');
      i++;
      value = out;
    } else {
      const m = /^[^\s()]+/.exec(src.slice(i));
      if (!m) fail('Expected a value');
      i += m![0].length;
      value = m![0];
    }
    if (isNumber(colId!) && typeof value === 'string' && value !== '' && !Number.isNaN(Number(value))) value = Number(value);
    return { type: 'condition', colId: colId!, op, value };
  };
  const join = (op: 'AND' | 'OR', parts: AdvancedFilterModel[]): AdvancedFilterModel => (parts.length === 1 ? parts[0] : { type: 'join', op, conditions: parts });
  const andExpr = (): AdvancedFilterModel => {
    const parts = [condition()];
    while (word('AND')) parts.push(condition());
    return join('AND', parts);
  };
  const orExpr = (): AdvancedFilterModel => {
    const parts = [andExpr()];
    while (word('OR')) parts.push(andExpr());
    return join('OR', parts);
  };
  ws();
  if (i >= src.length) return null;
  const model = orExpr();
  ws();
  if (i < src.length) fail('Unexpected text');
  return model;
}

declare module '@aurum-grid/core' {
  interface Grid<T> {
    setAdvancedFilterModel(model: AdvancedFilterModel | AgAdvancedFilterModel | null): void;
    getAdvancedFilterModel(): AdvancedFilterModel | null;
    getAdvancedFilterExpression(): string;
    /** Open the advanced filter builder (anchored to an element, or centred over the grid). */
    showAdvancedFilterBuilder(anchor?: HTMLElement, source?: 'api' | 'ui'): void;
    hideAdvancedFilterBuilder(): void;
    /** Read an expression typed in the advanced filter bar's language and apply it. Returns an error message, or null. */
    setAdvancedFilterExpression(text: string): string | null;
  }
}

type FilterAction = 'apply' | 'clear' | 'reset' | 'cancel';

export const AdvancedFilterModule: GridModule = {
  name: 'AdvancedFilterModule',
  install(grid: Grid<any>) {
    let model: AdvancedFilterModel | null = null;
    const kind = (colId: string) => {
      const c = grid.getColumn(colId);
      return c ? filterKindFor(c, true) : null;
    };
    const isNum = (colId: string) => kind(colId) === 'number';
    const isDate = (colId: string) => kind(colId) === 'date';
    const isBool = (colId: string) => kind(colId) === 'boolean';
    const opsFor = (colId: string) => (isBool(colId) ? BOOL_OPS : isNum(colId) || isDate(colId) ? NUM_OPS : TEXT_OPS);
    const firstOp = (colId: string): AdvancedOp => (isBool(colId) ? 'true' : isNum(colId) || isDate(colId) ? 'greaterThan' : 'contains');
    const opts = () => grid.options as Record<string, any>;
    /** The columns the advanced filter offers: filterable ones; hidden ones only with includeHiddenColumnsInAdvancedFilter. */
    const filterCols = (): Column[] => grid.getColumns().filter((c) => filterKindFor(c, true) && filterKindFor(c, true) !== 'custom' && !c.isAutoGroup && !c.isSelectionColumn && !c.isRowNumber && (c.visible || !!opts().includeHiddenColumnsInAdvancedFilter));
    const headerOf = (id: string) => grid.getColumn(id)?.headerName ?? id;
    const colIdOf = (name: string) => {
      const lower = name.toLowerCase();
      const cols = grid.getColumns();
      return (cols.find((c) => c.headerName.toLowerCase() === lower) ?? cols.find((c) => c.colId.toLowerCase() === lower))?.colId;
    };
    let builderOpen = false;
    const setBuilderVisible = (visible: boolean, source: 'api' | 'ui') => {
      if (builderOpen === visible) return;
      builderOpen = visible;
      grid.dispatch('advancedFilterBuilderVisibleChanged' as never, { source, visible } as never);
    };

    /* ---- the filter bar (enableAdvancedFilter) ---- */
    let bar: HTMLElement | null = null;
    let barInput: HTMLInputElement | null = null;
    let barError: HTMLElement | null = null;
    const syncBar = () => {
      if (barInput && document.activeElement !== barInput) barInput.value = api.getAdvancedFilterExpression();
      if (barError) barError.hidden = true;
      barInput?.removeAttribute('aria-invalid');
    };
    const renderBar = () => {
      bar?.remove();
      bar = barInput = barError = null;
      const o = opts();
      if (!o.enableAdvancedFilter) return;
      const params = o.advancedFilterParams ?? {};
      const buttons: FilterAction[] = params.buttons ?? ['apply'];
      barInput = h('input', {
        class: 'agr-input agr-adv-bar-input', type: 'text', spellcheck: 'false', autocomplete: 'off',
        placeholder: grid.t('advancedFilterPlaceholder', 'Filter… e.g. [Region] = "EMEA" AND [P&L] > 0'),
        'aria-label': grid.t('advancedFilter', 'Advanced filter'),
      }) as HTMLInputElement;
      barError = h('span', { class: 'agr-adv-bar-error', role: 'alert', hidden: true });
      const runApply = () => {
        const err = api.setAdvancedFilterExpression(barInput!.value);
        if (err) {
          barError!.textContent = err;
          barError!.hidden = false;
          barInput!.setAttribute('aria-invalid', 'true');
        }
      };
      barInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          runApply();
        } else if (e.key === 'Escape') syncBar();
      });
      barInput.addEventListener('input', () => {
        barError!.hidden = true;
        barInput!.removeAttribute('aria-invalid');
        // with no Apply button the bar applies as you type, when the text reads
        if (!buttons.includes('apply')) {
          try {
            api.setAdvancedFilterModel(parseAdvancedFilter(barInput!.value, colIdOf, isNum));
          } catch {
            /* keep the current filter until the text reads */
          }
        }
      });
      const label: Record<FilterAction, string> = {
        apply: grid.t('advancedFilterApply', 'Apply'),
        clear: grid.t('advancedFilterClear', 'Clear'),
        reset: grid.t('advancedFilterReset', 'Reset'),
        cancel: grid.t('advancedFilterCancel', 'Cancel'),
      };
      const btns = buttons.map((a) => {
        const b = h('button', { type: 'button', class: a === 'apply' ? 'agr-btn' : 'agr-btn agr-btn-ghost', 'data-action': a, text: label[a] });
        b.addEventListener('click', () => {
          if (a === 'apply') runApply();
          else if (a === 'clear') barInput!.value = '';
          else if (a === 'reset') api.setAdvancedFilterModel(null);
          else syncBar();
        });
        return b;
      });
      const kids: Node[] = [icon('filter', 14), barInput, barError, ...btns];
      if (!params.suppressBuilderButton) {
        const builder = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost agr-adv-builder-btn', text: grid.t('advancedFilterBuilderButton', 'Builder') });
        builder.addEventListener('click', () => api.showAdvancedFilterBuilder(builder, 'ui'));
        kids.push(builder);
      }
      bar = h('div', { class: 'agr-adv-bar', role: 'search', 'aria-label': grid.t('advancedFilter', 'Advanced filter') }, kids);
      const parent = o.advancedFilterParent as HTMLElement | null | undefined;
      if (parent) parent.append(bar);
      else grid.eMain.before(bar);
      syncBar();
    };

    const api = {
      setAdvancedFilterModel(m: AdvancedFilterModel | AgAdvancedFilterModel | null) {
        const n = normalizeAdvancedFilterModel(m);
        model = n && (n.type === 'condition' || n.conditions.length) ? n : null;
        grid.moduleState.set('advancedFilter', model);
        grid.addFilterHook('advanced', model
          ? (node: RowNode) => evaluateAdvancedFilter(model!, (id) => grid.getCellValue(node, id), (id) => grid.getCellFormatted(node, id), isNum, isDate)
          : null);
        syncBar();
      },
      getAdvancedFilterModel: () => (model ? structuredClone(model) : null),
      getAdvancedFilterExpression: () => describeAdvancedFilter(model, headerOf),
      setAdvancedFilterExpression(text: string): string | null {
        try {
          api.setAdvancedFilterModel(parseAdvancedFilter(text, colIdOf, isNum));
          return null;
        } catch (err) {
          return (err as Error).message;
        }
      },
      hideAdvancedFilterBuilder() {
        if (!builderOpen) return;
        grid.popups.close();
      },
      showAdvancedFilterBuilder(anchor?: HTMLElement, source: 'api' | 'ui' = 'api') {
        const bp = opts().advancedFilterBuilderParams ?? {};
        const cols = filterCols();
        const draft: AdvancedJoin = model?.type === 'join' ? structuredClone(model) : { type: 'join', op: 'AND', conditions: model ? [structuredClone(model)] : [] };
        const newCondition = (): AdvancedCondition => {
          const first = cols[0]?.colId ?? '';
          return { type: 'condition', colId: first, op: firstOp(first), value: '' };
        };
        // nested groups made through the API are kept as they are (shown read-only, removable)
        if (!draft.conditions.length) draft.conditions = [newCondition()];
        const wrap = h('div', { class: 'agr-adv-builder' });
        wrap.style.minWidth = `${bp.minWidth ?? 500}px`;
        const preview = h('code', { class: 'agr-adv-preview' });
        const moveButtons = (i: number): HTMLElement[] => {
          if (!bp.showMoveButtons) return [];
          const up = h('button', { type: 'button', class: 'agr-icon-btn agr-adv-move-up', 'aria-label': grid.t('advancedFilterMoveUp', 'Move up'), title: grid.t('advancedFilterMoveUp', 'Move up'), disabled: i === 0 }, [icon('asc', 13)]);
          const down = h('button', { type: 'button', class: 'agr-icon-btn agr-adv-move-down', 'aria-label': grid.t('advancedFilterMoveDown', 'Move down'), title: grid.t('advancedFilterMoveDown', 'Move down'), disabled: i === draft.conditions.length - 1 }, [icon('desc', 13)]);
          up.addEventListener('click', () => {
            [draft.conditions[i - 1], draft.conditions[i]] = [draft.conditions[i], draft.conditions[i - 1]];
            render();
          });
          down.addEventListener('click', () => {
            [draft.conditions[i + 1], draft.conditions[i]] = [draft.conditions[i], draft.conditions[i + 1]];
            render();
          });
          return [up, down];
        };
        const render = () => {
          wrap.replaceChildren();
          const joinSel = h('select', { class: 'agr-input', 'aria-label': grid.t('match', 'Match') });
          for (const [v, t] of [['AND', grid.t('allConditions', 'all conditions (AND)')], ['OR', grid.t('anyCondition', 'any condition (OR)')]]) joinSel.append(h('option', { value: v, text: t, selected: draft.op === v }));
          joinSel.addEventListener('change', () => {
            draft.op = joinSel.value as 'AND' | 'OR';
            updatePreview();
          });
          wrap.append(h('label', { class: 'agr-inline-field' }, [h('span', { text: grid.t('matchLabel', 'Match:') }), joinSel]));
          draft.conditions.forEach((c, i) => {
            if (c.type === 'join') {
              const del = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': grid.t('removeConditionGroup', 'Remove condition group {0}', [i + 1]), title: grid.t('remove', 'Remove') }, [icon('close', 13)]);
              del.addEventListener('click', () => {
                draft.conditions.splice(i, 1);
                render();
              });
              wrap.append(h('div', { class: 'agr-adv-row agr-adv-group' }, [
                h('code', { class: 'agr-adv-nested', text: `(${describeAdvancedFilter(c, headerOf)})` }),
                ...moveButtons(i),
                del,
              ]));
              return;
            }
            const cond = c;
            const colSel = h('select', { class: 'agr-input', 'aria-label': grid.t('conditionColumn', 'Condition {0} column', [i + 1]) });
            if (bp.pillSelectMinWidth !== undefined) colSel.style.minWidth = `${bp.pillSelectMinWidth}px`;
            if (bp.pillSelectMaxWidth !== undefined) colSel.style.maxWidth = `${bp.pillSelectMaxWidth}px`;
            for (const col of cols) colSel.append(h('option', { value: col.colId, text: col.headerName, selected: col.colId === cond.colId }));
            const ops = opsFor(cond.colId);
            const opSel = h('select', { class: 'agr-input', 'aria-label': grid.t('conditionOperator', 'Condition {0} operator', [i + 1]) });
            for (const o of ops) opSel.append(h('option', { value: o, text: grid.t(`advOp_${o}`, OP_TEXT[o]), selected: o === cond.op }));
            const val = h('input', { class: 'agr-input', 'aria-label': grid.t('conditionValue', 'Condition {0} value', [i + 1]), type: isNum(cond.colId) ? 'number' : isDate(cond.colId) ? 'date' : 'text', placeholder: grid.t('value', 'Value') });
            val.value = cond.value == null ? '' : String(cond.value);
            val.hidden = NO_VALUE.has(cond.op);
            const del = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': grid.t('removeCondition', 'Remove condition {0}', [i + 1]), title: grid.t('remove', 'Remove') }, [icon('close', 13)]);
            colSel.addEventListener('change', () => {
              cond.colId = colSel.value;
              cond.op = firstOp(cond.colId);
              render();
            });
            opSel.addEventListener('change', () => {
              cond.op = opSel.value as AdvancedOp;
              val.hidden = NO_VALUE.has(cond.op);
              updatePreview();
            });
            val.addEventListener('input', () => {
              cond.value = isNum(cond.colId) && val.value !== '' ? Number(val.value) : val.value;
              updatePreview();
            });
            del.addEventListener('click', () => {
              draft.conditions.splice(i, 1);
              render();
            });
            wrap.append(h('div', { class: 'agr-adv-row' }, [colSel, opSel, val, ...moveButtons(i), del]));
          });
          const add = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: grid.t('addCondition', '+ Add condition') });
          if (bp.addSelectWidth !== undefined) add.style.minWidth = `${bp.addSelectWidth}px`;
          add.addEventListener('click', () => {
            draft.conditions.push(newCondition());
            render();
          });
          const buttons: FilterAction[] = bp.buttons ?? ['apply', 'cancel'];
          const label: Record<FilterAction, string> = {
            apply: grid.t('apply', 'Apply'),
            clear: grid.t('clear', 'Clear'),
            reset: grid.t('advancedFilterReset', 'Reset'),
            cancel: grid.t('cancel', 'Cancel'),
          };
          const actionBtns = buttons.map((a) => {
            const b = h('button', { type: 'button', class: a === 'apply' ? 'agr-btn' : 'agr-btn agr-btn-ghost', 'data-action': a, text: label[a] });
            b.addEventListener('click', () => {
              if (a === 'apply') {
                const valid = draft.conditions.filter((c) => c.type === 'join' || NO_VALUE.has(c.op) || (c.value !== '' && c.value != null));
                api.setAdvancedFilterModel(valid.length ? { ...draft, conditions: valid } : null);
                grid.popups.close();
              } else if (a === 'clear') {
                // clears the builder without changing the applied filter
                draft.conditions = [newCondition()];
                render();
              } else if (a === 'reset') {
                api.setAdvancedFilterModel(null);
                draft.conditions = [newCondition()];
                render();
              } else grid.popups.close();
            });
            return b;
          });
          wrap.append(add, h('div', { class: 'agr-adv-label', text: grid.t('expression', 'Expression') }), preview, h('div', { class: 'agr-adv-actions' }, actionBtns));
          updatePreview();
        };
        const updatePreview = () => {
          preview.textContent = describeAdvancedFilter(draft, headerOf) || '(no conditions)';
        };
        render();
        grid.popups.show(anchor ?? bar ?? grid.eRoot, h('div', {}, [h('div', { class: 'agr-popup-title', text: grid.t('advancedFilter', 'Advanced filter') }), wrap]), {
          label: grid.t('advancedFilterBuilder', 'Advanced filter builder'),
          className: 'agr-adv-builder-popup',
          onClose: () => setBuilderVisible(false, 'ui'),
        });
        setBuilderVisible(true, source);
      },
    };
    Object.assign(grid, api);
    const saved = grid.moduleState.get('advancedFilter') as AdvancedFilterModel | undefined;
    if (saved) api.setAdvancedFilterModel(saved);
    renderBar();
    const onOptions = (patch: Record<string, unknown>) => {
      if ('enableAdvancedFilter' in patch || 'advancedFilterParent' in patch || 'advancedFilterParams' in patch) {
        renderBar();
        if ('enableAdvancedFilter' in patch) {
          grid.renderHeader();
          grid.onFilterChanged();
        }
      }
    };
    grid.hooks.optionsChanged.add(onOptions);
    const off = grid.addEventListener('stateUpdated', () => {
      const s = (grid.moduleState.get('advancedFilter') as AdvancedFilterModel | null | undefined) ?? null;
      if (JSON.stringify(s) !== JSON.stringify(model)) api.setAdvancedFilterModel(s);
    });
    return () => {
      off();
      grid.hooks.optionsChanged.delete(onOptions);
      bar?.remove();
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
