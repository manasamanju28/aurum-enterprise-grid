# Governance features

Features for banks and regulated teams that other data grids don't include.

## Column masking

```ts
columnDefs: [
  { field: 'customer', mask: 'initials' },   // "Ada Lovelace" → "A. L."
  { field: 'email', mask: 'email' },         // "ada@bank.com" → "a•••@•••.com"
  { field: 'iban', mask: 'last4' },          // → "•••• 5555"
  { field: 'salary', mask: 'full' },         // → "••••••"
  { field: 'ssn', mask: (v) => `***-**-${String(v).slice(-4)}` },
]

// reveal for an authorised role (from your auth system)
grid.setColumnsUnmasked(['customer', 'email', 'iban'], user.roles.includes('compliance'));
```

Masked values are hidden in cells, copy, CSV/JSON/XML/Excel/PDF, charts, `getCellValue()` and the quick filter.
Sorting, filtering and editing are disabled while a column is masked. Masking is a presentation control:
anything that must never reach a user should be removed on the server.

## Tamper-evident audit trail

```ts
import { createAuditTrail, verifyAuditChain } from 'aurum-grid';

const audit = createAuditTrail(grid, {
  user: () => session.userId,
  onRecord: (r) => fetch('/api/audit', { method: 'POST', body: JSON.stringify(r) }), // to your SIEM
  onShowHistory: (records, cell) => showMyHistoryDialog(records, cell),          // right-click → Cell history
});

const { ok, brokenAt } = await audit.verify();   // detects any altered, removed or re-ordered record
download('audit.json', audit.toJson());
```

Each record has `seq, at, user, action, rowId, colId, column, oldValue, newValue, prevHash, hash`.
`hash = SHA-256(record without hash)`, and each record includes the previous record's hash.

## Change tracking

```ts
import { takeSnapshot, highlightChanges } from 'aurum-grid';
const before = takeSnapshot(grid);              // e.g. at start of day
const tracker = highlightChanges(grid, before); // changed cells amber, new rows green, summary in status bar
tracker.diff();      // { added, removed, changed, changedCells }
tracker.rebase();    // accept changes
```

## Anomaly detection

```ts
import { highlightAnomalies } from 'aurum-grid';
const a = highlightAnomalies(grid, { columns: ['amount'], threshold: 3.5 });
a.anomalies(); // [{ rowId, colId, value, score, direction, reason }]
```

Uses the median absolute deviation, which isn't skewed by the outliers it is looking for.
