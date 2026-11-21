/** Which features are in Aurum Grid Community (free, MIT) and Enterprise. Mirrors docs/editions.md. */
export type Edition = 'community' | 'enterprise';

export const EDITION_ROWS: Array<{ feature: string; edition: Edition }> = [
  { feature: 'Client-side row model, virtual scrolling for 100,000+ rows', edition: 'community' },
  { feature: 'Sorting, text / number / date filters, quick filter, floating filters', edition: 'community' },
  { feature: 'Cell and full-row editing, validation, undo / redo, batch editing', edition: 'community' },
  { feature: 'Row selection, checkboxes, row dragging, clipboard', edition: 'community' },
  { feature: 'Column groups, pinning, resizing, moving, auto-size', edition: 'community' },
  { feature: 'Row spanning and right-to-left (RTL) layouts', edition: 'community' },
  { feature: 'Pagination and the infinite row model', edition: 'community' },
  { feature: 'CSV export, calculated columns, PII masking', edition: 'community' },
  { feature: 'Themes, keyboard navigation, WCAG 2.2 AA tests, strict CSP', edition: 'community' },
  { feature: 'React, Angular 20–22, Vue, web component and plain JavaScript', edition: 'community' },
  { feature: 'Migration codemod and one-prompt migration for AI coding assistants', edition: 'community' },
  { feature: 'Row grouping, aggregation, group footers and grand totals', edition: 'enterprise' },
  { feature: 'Tree data and master / detail', edition: 'enterprise' },
  { feature: 'Pivoting', edition: 'enterprise' },
  { feature: 'Server-side row model: grouping, sorting and filtering on your server', edition: 'enterprise' },
  { feature: 'Server-side tree data, pivoting and transactions', edition: 'enterprise' },
  { feature: 'Viewport row model for live data', edition: 'enterprise' },
  { feature: 'Set filter and advanced filter', edition: 'enterprise' },
  { feature: 'Excel import and export', edition: 'enterprise' },
  { feature: 'Range selection, fill handle, context menu, side bar and tool panels', edition: 'enterprise' },
  { feature: 'Saved and shareable views, bulk update', edition: 'enterprise' },
  { feature: 'Governance: audit trail, four-eyes approvals, export policy, change tracking', edition: 'enterprise' },
  { feature: 'Charts, dashboards, Gantt, AI Copilot, AI Studio and MCP server', edition: 'enterprise' },
  { feature: 'Email support and a licence key', edition: 'enterprise' },
];

/** Feature-catalog entries that need Enterprise (shown with a badge on the Features page). */
export const ENTERPRISE_EXAMPLES = new Set([
  'ai-commands', 'ai-agent', 'mcp', 'import', 'tree', 'grouping', 'pivot', 'charts', 'views', 'master',
  'ss-tree', 'ss-pivot', 'viewport', 'fill', 'selection', 'group-totals', 'explain', 'compare', 'smart-data',
]);
