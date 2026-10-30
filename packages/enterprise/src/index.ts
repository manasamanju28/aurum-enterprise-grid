import { ModuleRegistry, type GridModule } from '@aurum-grid/core';
import { PivotModule } from './pivot.js';
import { RangeSelectionModule } from './range.js';
import { ExcelExportModule } from './excel.js';
import { AdvancedFilterModule } from './advanced-filter.js';
import { SideBarModule } from './sidebar.js';
import { ContextMenuModule, SavedViewsModule } from './extras.js';

export * from './pivot.js';
export * from './range.js';
export * from './excel.js';
export * from './advanced-filter.js';
export * from './sidebar.js';
export * from './extras.js';
export * from './import.js';
export * from './sync.js';

export const AllEnterpriseModules: GridModule[] = [
  RangeSelectionModule,
  ExcelExportModule,
  AdvancedFilterModule,
  PivotModule,
  SideBarModule,
  ContextMenuModule,
  SavedViewsModule,
];

/**
 * Opt in to every enterprise feature. Call once before creating grids:
 *   import { registerEnterprise } from '@aurum-grid/enterprise';
 *   import '@aurum-grid/enterprise/styles.css';
 *   registerEnterprise();
 */
export function registerEnterprise(modules: GridModule[] = AllEnterpriseModules): void {
  ModuleRegistry.register(...modules);
}
export { createAuditTrail, verifyAuditChain, sha256Hex, takeSnapshot, compareSnapshots, highlightChanges, detectAnomalies, highlightAnomalies } from './governance.js';
export type { AuditRecord, AuditTrail, AuditTrailOptions, Snapshot, SnapshotDiff, ChangeHighlighter, Anomaly, AnomalyHighlighter } from './governance.js';
export { createApprovalWorkflow, createExportPolicy, createCellComments, createUsageTracker } from './workflow.js';
export type { ChangeRequest, ApprovalWorkflow, ApprovalWorkflowOptions, ExportPolicyOptions, CellComment, CellComments, CellCommentsOptions, UsageEvent, UsageTrackerOptions } from './workflow.js';
export * from './compliance.js';
