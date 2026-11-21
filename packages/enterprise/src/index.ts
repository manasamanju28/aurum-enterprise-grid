import { ModuleRegistry, type GridModule } from '@aurum-grid/core';
import { PivotModule } from './pivot.js';
import { RangeSelectionModule } from './range.js';
import { ExcelExportModule } from './excel.js';
import { PdfExportModule } from './pdf.js';
import { AdvancedFilterModule } from './advanced-filter.js';
import { SideBarModule } from './sidebar.js';
import { ContextMenuModule, SavedViewsModule } from './extras.js';
import { InsightsModule } from './insights.js';
import { SmartDataModule } from './smart-data.js';
import { RowGroupingModule } from './row-grouping.js';
import { ServerSideRowModelModule } from './server-side.js';
import { ViewportRowModelModule } from './viewport.js';
import { LicenseModule, LicenseManager } from './licensing.js';

export * from './pivot.js';
export * from './range.js';
export * from './excel.js';
export * from './excel-writer.js';
export * from './pdf.js';
export * from './pdf-shaping.js';
export * from './smart-data.js';
export * from './advanced-filter.js';
export * from './sidebar.js';
export * from './extras.js';
export * from './import.js';
export * from './sync.js';
export * from './licensing.js';
export { RowGroupingModule, rowGroupingEngine } from './row-grouping.js';
export * from './insights.js';
export { ServerSideRowModel, ServerSideRowModelModule } from './server-side.js';
export { ViewportRowModel, ViewportRowModelModule } from './viewport.js';
export { createMemoryServerSideDatasource } from './memory-datasource.js';
export type { MemoryServerSideOptions } from './memory-datasource.js';

/** Master / detail rows (masterDetail, detailCellRenderer). */
export const MasterDetailModule: GridModule = { name: 'MasterDetail', install() {} };
/** filter: 'set' — pick values from a list. */
export const SetFilterModule: GridModule = { name: 'SetFilter', install() {} };
/** api.bulkUpdate(): set one column on many rows with validation, undo, audit and approval. */
export const BulkUpdateModule: GridModule = { name: 'BulkUpdate', install() {} };

export const AllEnterpriseModules: GridModule[] = [
  LicenseModule,
  RowGroupingModule,
  ServerSideRowModelModule,
  ViewportRowModelModule,
  MasterDetailModule,
  SetFilterModule,
  BulkUpdateModule,
  RangeSelectionModule,
  ExcelExportModule,
  PdfExportModule,
  AdvancedFilterModule,
  PivotModule,
  SideBarModule,
  ContextMenuModule,
  SavedViewsModule,
  InsightsModule,
  SmartDataModule,
];

/**
 * Turn on Aurum Grid Enterprise. Call once before creating grids:
 *   import { registerEnterprise } from '@aurum-grid/enterprise';
 *   import '@aurum-grid/enterprise/styles.css';
 *   registerEnterprise({ licenseKey: 'AGRID1.…' });   // omit the key during the 30-day trial
 *
 * The licence check is always included, even when you pass your own module list.
 */
export function registerEnterprise(opts: GridModule[] | { licenseKey?: string | null; modules?: GridModule[] } = {}): void {
  const { licenseKey, modules = AllEnterpriseModules } = Array.isArray(opts) ? { modules: opts, licenseKey: undefined } : opts;
  ModuleRegistry.register(LicenseModule, ...modules.filter((m) => m !== LicenseModule));
  if (licenseKey) void LicenseManager.setLicenseKey(licenseKey);
}
export { createAuditTrail, verifyAuditChain, sha256Hex, takeSnapshot, compareSnapshots, highlightChanges, detectAnomalies, highlightAnomalies } from './governance.js';
export type { AuditRecord, AuditTrail, AuditTrailOptions, Snapshot, SnapshotDiff, ChangeHighlighter, Anomaly, AnomalyHighlighter } from './governance.js';
export { createApprovalWorkflow, createExportPolicy, createCellComments, createUsageTracker } from './workflow.js';
export type { ChangeRequest, ApprovalWorkflow, ApprovalWorkflowOptions, ExportPolicyOptions, CellComment, CellComments, CellCommentsOptions, UsageEvent, UsageTrackerOptions } from './workflow.js';
export * from './compliance.js';
