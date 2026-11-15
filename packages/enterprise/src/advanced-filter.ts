import { h, icon, evaluateSimpleFilter, filterKindFor, type Grid, type GridModule, type RowNode, type SimpleFilterModel } from '@aurum-grid/core';

export type AdvancedOp =
  | 'contains' | 'notContains' | 'equals' | 'notEqual' | 'startsWith' | 'endsWith'
  | 'greaterThan' | 'greaterThanOrEqual' | 'lessThan' | 'lessThanOrEqual' | 'blank' | 'notBlank';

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
};
const TEXT_OPS: AdvancedOp[] = ['contains', 'notContains', 'equals', 'notEqual', 'startsWith', 'endsWith', 'blank', 'notBlank'];
const NUM_OPS: AdvancedOp[] = ['equals', 'notEqual', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'blank', 'notBlank'];

export function describeAdvancedFilter(model: AdvancedFilterModel | null, headerOf: (colId: string) => string = (c) => c): string {
  if (!model) return '';
  if (model.type === 'condition') {
    const v = model.op === 'blank' || model.op === 'notBlank' ? '' : typeof model.value === 'number' ? ` ${model.value}` : ` "${model.value ?? ''}"`;
    return `[${headerOf(model.colId)}] ${OP_TEXT[model.op]}${v}`;
  }
  const parts = model.conditions.map((c) => (c.type === 'join' && c.conditions.length > 1 ? `(${describeAdvancedFilter(c, headerOf)})` : describeAdvancedFilter(c, headerOf)));
  return parts.filter(Boolean).join(` ${model.op} `);
}

export function evaluateAdvancedFilter(model: AdvancedFilterModel, getValue: (colId: string) => unknown, getText: (colId: string) => string, isNumber: (colId: string) => boolean): boolean {
  if (model.type === 'join') {
    if (!model.conditions.length) return true;
    return model.op === 'AND'
      ? model.conditions.every((c) => evaluateAdvancedFilter(c, getValue, getText, isNumber))
      : model.conditions.some((c) => evaluateAdvancedFilter(c, getValue, getText, isNumber));
  }
  const numeric = isNumber(model.colId);
  const simple: SimpleFilterModel = numeric
    ? { filterType: 'number', type: model.op as never, filter: model.value === '' || model.value == null ? undefined : Number(model.value) }
    : { filterType: 'text', type: model.op as never, filter: model.value == null ? '' : String(model.value) };
  return evaluateSimpleFilter(simple, getValue(model.colId), numeric ? undefined : getText(model.colId));
}

declare module '@aurum-grid/core' {
  interface Grid<T> {
    setAdvancedFilterModel(model: AdvancedFilterModel | null): void;
    getAdvancedFilterModel(): AdvancedFilterModel | null;
    getAdvancedFilterExpression(): string;
    showAdvancedFilterBuilder(anchor: HTMLElement): void;
  }
}

export const AdvancedFilterModule: GridModule = {
  name: 'AdvancedFilterModule',
  install(grid: Grid<any>) {
    let model: AdvancedFilterModel | null = null;
    const isNum = (colId: string) => {
      const c = grid.getColumn(colId);
      return !!c && filterKindFor(c) === 'number';
    };
    const api = {
      setAdvancedFilterModel(m: AdvancedFilterModel | null) {
        model = m && (m.type === 'condition' || m.conditions.length) ? m : null;
        grid.moduleState.set('advancedFilter', model);
        grid.addFilterHook('advanced', model
          ? (node: RowNode) => evaluateAdvancedFilter(model!, (id) => grid.getCellValue(node, id), (id) => grid.getCellFormatted(node, id), isNum)
          : null);
      },
      getAdvancedFilterModel: () => (model ? structuredClone(model) : null),
      getAdvancedFilterExpression: () => describeAdvancedFilter(model, (id) => grid.getColumn(id)?.headerName ?? id),
      showAdvancedFilterBuilder(anchor: HTMLElement) {
        const cols = grid.getColumns().filter((c) => filterKindFor(c) && !c.isAutoGroup);
        const draft: AdvancedJoin = model?.type === 'join' ? structuredClone(model) : { type: 'join', op: 'AND', conditions: model ? [structuredClone(model)] : [] };
        // nested groups made through the API are kept as they are (shown read-only, removable)
        if (!draft.conditions.length) draft.conditions = [{ type: 'condition', colId: cols[0]?.colId ?? '', op: isNum(cols[0]?.colId ?? '') ? 'greaterThan' : 'contains', value: '' }];
        const wrap = h('div', { class: 'agr-adv-builder' });
        const preview = h('code', { class: 'agr-adv-preview' });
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
                h('code', { class: 'agr-adv-nested', text: `(${describeAdvancedFilter(c, (id) => grid.getColumn(id)?.headerName ?? id)})` }),
                del,
              ]));
              return;
            }
            const cond = c;
            const colSel = h('select', { class: 'agr-input', 'aria-label': grid.t('conditionColumn', 'Condition {0} column', [i + 1]) });
            for (const col of cols) colSel.append(h('option', { value: col.colId, text: col.headerName, selected: col.colId === cond.colId }));
            const ops = isNum(cond.colId) ? NUM_OPS : TEXT_OPS;
            const opSel = h('select', { class: 'agr-input', 'aria-label': grid.t('conditionOperator', 'Condition {0} operator', [i + 1]) });
            for (const o of ops) opSel.append(h('option', { value: o, text: grid.t(`advOp_${o}`, OP_TEXT[o]), selected: o === cond.op }));
            const val = h('input', { class: 'agr-input', 'aria-label': grid.t('conditionValue', 'Condition {0} value', [i + 1]), type: isNum(cond.colId) ? 'number' : 'text', placeholder: grid.t('value', 'Value') });
            val.value = cond.value == null ? '' : String(cond.value);
            val.hidden = cond.op === 'blank' || cond.op === 'notBlank';
            const del = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': grid.t('removeCondition', 'Remove condition {0}', [i + 1]), title: grid.t('remove', 'Remove') }, [icon('close', 13)]);
            colSel.addEventListener('change', () => {
              cond.colId = colSel.value;
              cond.op = isNum(cond.colId) ? 'greaterThan' : 'contains';
              render();
            });
            opSel.addEventListener('change', () => {
              cond.op = opSel.value as AdvancedOp;
              val.hidden = cond.op === 'blank' || cond.op === 'notBlank';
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
            wrap.append(h('div', { class: 'agr-adv-row' }, [colSel, opSel, val, del]));
          });
          const add = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: grid.t('addCondition', '+ Add condition') });
          add.addEventListener('click', () => {
            const first = cols[0]?.colId ?? '';
            draft.conditions.push({ type: 'condition', colId: first, op: isNum(first) ? 'greaterThan' : 'contains', value: '' });
            render();
          });
          const apply = h('button', { type: 'button', class: 'agr-btn', text: grid.t('apply', 'Apply') });
          apply.addEventListener('click', () => {
            const valid = draft.conditions.filter((c) => c.type === 'join' || c.op === 'blank' || c.op === 'notBlank' || (c.value !== '' && c.value != null));
            api.setAdvancedFilterModel(valid.length ? { ...draft, conditions: valid } : null);
            grid.popups.close();
          });
          const clear = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: grid.t('clear', 'Clear') });
          clear.addEventListener('click', () => {
            api.setAdvancedFilterModel(null);
            grid.popups.close();
          });
          wrap.append(add, h('div', { class: 'agr-adv-label', text: grid.t('expression', 'Expression') }), preview, h('div', { class: 'agr-adv-actions' }, [clear, apply]));
          updatePreview();
        };
        const updatePreview = () => {
          preview.textContent = describeAdvancedFilter(draft, (id) => grid.getColumn(id)?.headerName ?? id) || '(no conditions)';
        };
        render();
        grid.popups.show(anchor, h('div', {}, [h('div', { class: 'agr-popup-title', text: grid.t('advancedFilter', 'Advanced filter') }), wrap]), { label: grid.t('advancedFilterBuilder', 'Advanced filter builder') });
      },
    };
    Object.assign(grid, api);
    const saved = grid.moduleState.get('advancedFilter') as AdvancedFilterModel | undefined;
    if (saved) api.setAdvancedFilterModel(saved);
    const off = grid.addEventListener('stateUpdated', () => {
      const s = (grid.moduleState.get('advancedFilter') as AdvancedFilterModel | null | undefined) ?? null;
      if (JSON.stringify(s) !== JSON.stringify(model)) api.setAdvancedFilterModel(s);
    });
    return () => {
      off();
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
