import type { Grid } from './grid.js';

/** An optional feature bundle. `install` runs for every grid created after registration. */
export interface GridModule {
  name: string;
  /** Modules this one needs (by name). */
  dependsOn?: string[];
  install(grid: Grid<any>): void | (() => void);
  /** Implementations handed to the grid when the module is registered (see ModuleRegistry.getProvider). */
  provides?: Record<string, unknown>;
}

const registered = new Map<string, GridModule>();
const providers = new Map<string, unknown>();
const warned = new Set<string>();

/** Enterprise features, and the module that turns each one on. */
export const ENTERPRISE_FEATURES = {
  rowGrouping: { module: 'RowGrouping', label: 'Row grouping and aggregation' },
  treeData: { module: 'RowGrouping', label: 'Tree data' },
  masterDetail: { module: 'MasterDetail', label: 'Master / detail' },
  serverSide: { module: 'ServerSideRowModel', label: 'The server-side row model' },
  viewport: { module: 'ViewportRowModel', label: 'The viewport row model' },
  setFilter: { module: 'SetFilter', label: 'The set filter' },
  bulkUpdate: { module: 'BulkUpdate', label: 'Bulk update' },
} as const;
export type EnterpriseFeature = keyof typeof ENTERPRISE_FEATURES;

/**
 * True when the Enterprise module for `feature` is registered. Otherwise logs one warning naming the
 * package to install, and returns false so Community grids carry on without the feature.
 */
export function hasEnterpriseFeature(feature: EnterpriseFeature): boolean {
  const f = ENTERPRISE_FEATURES[feature];
  if (registered.has(f.module)) return true;
  if (!warned.has(feature)) {
    warned.add(feature);
    console.warn(`Aurum Grid: ${f.label} is an Enterprise feature. Install @aurum-grid/enterprise and call registerEnterprise() to use it (free 30-day trial). https://www.npmjs.com/package/@aurum-grid/enterprise`);
  }
  return false;
}

export const ModuleRegistry = {
  register(...modules: GridModule[]): void {
    for (const m of modules) {
      for (const dep of m.dependsOn ?? []) {
        if (!registered.has(dep) && !modules.some((x) => x.name === dep)) {
          throw new Error(`Aurum Grid: module "${m.name}" requires "${dep}" to be registered first.`);
        }
      }
      registered.set(m.name, m);
      for (const [k, v] of Object.entries(m.provides ?? {})) providers.set(k, v);
    }
  },
  registerModules(modules: GridModule[]): void {
    this.register(...modules);
  },
  isRegistered(name: string): boolean {
    return registered.has(name);
  },
  getRegistered(): GridModule[] {
    return [...registered.values()];
  },
  /** An implementation a module supplies to the grid (e.g. the row-grouping engine). */
  provide(name: string, impl: unknown): void {
    providers.set(name, impl);
  },
  getProvider<P>(name: string): P | undefined {
    return providers.get(name) as P | undefined;
  },
  /** Mainly for tests. */
  unregisterAll(): void {
    registered.clear();
    providers.clear();
    warned.clear();
  },
};
