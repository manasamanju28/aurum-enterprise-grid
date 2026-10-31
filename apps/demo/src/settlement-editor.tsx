import { useEffect, useRef } from 'react';
import type { CustomCellEditorProps } from '@aurum-grid/react';
import type { Settlement } from './data';

/** ISO 9362 BIC shape: 4-letter bank, 2-letter country, 2 alphanumeric location, optional 3 alphanumeric branch. */
export const BIC_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

export function validateSettlement(v: unknown): string | null {
  const s = v as Partial<Settlement> | null;
  if (!s || !s.account?.trim()) return 'Settlement account is required';
  if (!BIC_RE.test(String(s.bic ?? ''))) return 'BIC must be 8 or 11 characters, e.g. DBARGB2L';
  if (!s.reference?.trim() || s.reference.length > 35) return 'Reference is required (max 35 characters)';
  return null;
}

/**
 * A form inside the grid: three fields edited together, opened in a popup over the cell.
 * Written as a normal React component — the grid passes `value`, we report changes with onValueChange.
 */
export function SettlementEditor(props: CustomCellEditorProps) {
  const v = (props.value ?? { account: '', bic: '', reference: '' }) as Settlement;
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const set = (k: keyof Settlement) => (e: React.ChangeEvent<HTMLInputElement>) =>
    props.onValueChange({ ...v, [k]: k === 'bic' ? e.target.value.toUpperCase().replace(/\s/g, '') : e.target.value });
  const err = validateSettlement(v);
  return (
    <div className="si-form">
      <p className="si-title">Settlement instructions · {String((props.data as { tradeId?: string })?.tradeId ?? '')}</p>
      <label className="ctl"><span className="ctl-label">Account</span>
        <input ref={first} className="control" value={v.account} onChange={set('account')} maxLength={34} autoComplete="off" /></label>
      <label className="ctl"><span className="ctl-label">BIC / SWIFT</span>
        <input className="control" value={v.bic} onChange={set('bic')} maxLength={11} autoComplete="off" aria-invalid={!BIC_RE.test(v.bic)} aria-describedby="si-bic-hint" />
        <span id="si-bic-hint" className="hint-line">8 or 11 characters</span></label>
      <label className="ctl"><span className="ctl-label">Reference</span>
        <input className="control" value={v.reference} onChange={set('reference')} maxLength={35} autoComplete="off" /></label>
      {err && <p className="field-error" role="alert">{err}</p>}
      <div className="si-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => props.stopEditing(true)}>Cancel</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!!err} onClick={() => props.stopEditing()}>Save</button>
      </div>
    </div>
  );
}
