# Editing and custom cell editors

## Renderer vs editor (the AG Grid model, and ours)

| | Shows the value | Edits the value |
|---|---|---|
| AG Grid | `cellRenderer` | `cellEditor` |
| Aurum Grid | `cellRenderer` | `cellEditor` (same contract: `init`, `getGui`, `afterGuiAttached`, `getValue`, `isPopup`, `isCancelBeforeStart`, `isCancelAfterEnd`, `destroy`) |

Use a **renderer** for how the cell looks (badges, buttons, sparklines). Use an **editor** for what
appears while the user changes it, from a single input up to a whole form in a popup. A cell can
have both; the renderer comes back after editing.

## Turning editing on (always your choice)

Nothing is editable by default.

```ts
columnDefs: [
  { field: 'tradeId' },                                          // read-only
  { field: 'quantity', editable: true, validator: (v) => v > 0 ? null : 'Must be positive' },
  { field: 'price', editable: (p) => p.data.status === 'Pending' }, // only some rows
],
editType: 'fullRow',     // optional: edit the whole row at once
singleClickEdit: true,   // optional
batchEditing: true,      // optional: keep changes pending until Save
```

## Built-in editors

| `cellEditor` | What it is |
|---|---|
| `'text'` (default), `'number'`, `'date'`, `'largeText'` | Inline inputs |
| `'select'` | Native dropdown |
| `'richSelect'` | Searchable list in a popup (ARIA combobox): type to filter, arrows and Enter to choose |
| `'multiSelect'` | Checkbox list; the cell value becomes an array; Space toggles, Done saves |
| `'checkbox'` | Yes / No |

Choices with labels (store a key, show a name):

```ts
{ field: 'country', editable: true, cellEditor: 'richSelect',
  refData: { GB: 'United Kingdom', DE: 'Germany' } }            // cells show the labels too
{ field: 'desk', editable: true, cellEditor: 'select',
  cellEditorParams: { values: [{ value: 'FX', label: 'Foreign exchange' }, { value: 'RT', label: 'Rates' }] } }
{ field: 'book', editable: true, cellEditor: 'select',
  cellEditorParams: (p) => ({ values: booksFor(p.data.desk) }) }  // different choices per row
```

## A form inside the grid (popup editor)

**Plain JavaScript:**

```ts
class SettlementEditor {
  init(p) {
    this.gui = document.createElement('form');
    this.account = Object.assign(document.createElement('input'), { value: p.value.account });
    this.bic = Object.assign(document.createElement('input'), { value: p.value.bic });
    this.gui.append(this.account, this.bic);
  }
  getGui() { return this.gui; }
  afterGuiAttached() { this.account.focus(); }
  getValue() { return { account: this.account.value, bic: this.bic.value.toUpperCase() }; }
  isPopup() { return true; }
}

{ colId: 'settlement', field: 'settlement', editable: true, cellEditor: SettlementEditor,
  validator: (v) => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.bic) ? null : 'Invalid BIC' }
```

**React** (a controlled component):

```tsx
import { reactCellEditor, type CustomCellEditorProps } from '@aurum-grid/react';

function SettlementEditor({ value, onValueChange, stopEditing }: CustomCellEditorProps) {
  return (
    <div>
      <input autoFocus value={value.bic} onChange={(e) => onValueChange({ ...value, bic: e.target.value })} />
      <button onClick={() => stopEditing()}>Save</button>
      <button onClick={() => stopEditing(true)}>Cancel</button>
    </div>
  );
}
{ field: 'settlement', editable: true, cellEditor: reactCellEditor(SettlementEditor, { popup: true }) }
```

**Angular:** use `cellEditor: angularCellEditor(MyForm, { popup: true })` from `@aurum-grid/angular`. The
component declares `@Input() params`, `@Input() value` and `@Output() valueChange`, and calls
`params.stopEditing()`. Dependency injection works as usual. See `packages/angular/README.md`.

**Vue:** use `cellEditor: vueCellEditor(MyForm, { popup: true })`. The component gets `params` and
`value`, emits `update:value`, and calls `params.stopEditing()`.

**Keyboard inside a popup form:**

- Tab moves between the form's fields.
- Enter saves, unless focus is in a textarea or on a button.
- Escape cancels.
- Clicking outside saves.

Validators still run. If one fails, the popup stays open and shows the message.

## A different editor per row

```ts
cellEditorSelector: (p) => p.data.type === 'date' ? { component: 'date' }
  : p.data.type === 'choice' ? { component: 'richSelect', params: { values: p.data.choices } }
  : undefined, // fall back to cellEditor
```

## Full-row editing with custom editors

- Inline editors render inside their cells.
- Popup editors show a button in the cell that opens the popup.
- Closing the popup keeps the row in edit mode.
- Enter (or ✓) validates every field and saves the whole row as one undo step.
- Escape (or ✕) cancels.

## Buttons inside cells and the keyboard

- Buttons rendered inside cells (for example `rowActionsRenderer`) are not Tab stops, so the grid stays one Tab stop.
- Press **Enter** on the cell to move into its buttons, **Tab** to cycle through them, and **Escape** to return to the grid.
