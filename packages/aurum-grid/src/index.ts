/**
 * aurum-grid — the whole Aurum Grid suite from one import.
 *
 *   import { createGrid, registerEnterprise } from 'aurum-grid';
 *   import 'aurum-grid/styles.css';
 *
 * The advanced features (@aurum-grid/enterprise) are registered automatically when you import this entry point.
 */
import { registerEnterprise } from '@aurum-grid/enterprise';

export * from '@aurum-grid/core';
export * from '@aurum-grid/enterprise';
export * from '@aurum-grid/charts';
export * from '@aurum-grid/dashboard';
// Both charts and dashboard name an aggregation type 'Agg'; the dashboard one is the superset.
export type { Agg } from '@aurum-grid/dashboard';
// core and charts both describe a chart reference; they have the same shape
export type { ChartRef } from '@aurum-grid/core';
export * from '@aurum-grid/gantt';
export * as ai from '@aurum-grid/ai';

registerEnterprise();
