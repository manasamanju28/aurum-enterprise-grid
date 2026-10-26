/**
 * a-grid — the whole A Grid suite from one import.
 *
 *   import { createGrid, registerEnterprise } from 'a-grid';
 *   import 'a-grid/styles.css';
 *
 * Enterprise features are registered automatically when you import this entry point.
 */
import { registerEnterprise } from '@a-grid/enterprise';

export * from '@a-grid/core';
export * from '@a-grid/enterprise';
export * from '@a-grid/charts';
export * from '@a-grid/dashboard';
// Both charts and dashboard name an aggregation type 'Agg'; the dashboard one is the superset.
export type { Agg } from '@a-grid/dashboard';
export * from '@a-grid/gantt';
export * as ai from '@a-grid/ai';

registerEnterprise();
