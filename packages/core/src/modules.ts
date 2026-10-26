import type { Grid } from './grid.js';

/** An optional feature bundle. `install` runs for every grid created after registration. */
export interface GridModule {
  name: string;
  /** Modules this one needs (by name). */
  dependsOn?: string[];
  install(grid: Grid<any>): void | (() => void);
}

const registered = new Map<string, GridModule>();

export const ModuleRegistry = {
  register(...modules: GridModule[]): void {
    for (const m of modules) {
      for (const dep of m.dependsOn ?? []) {
        if (!registered.has(dep) && !modules.some((x) => x.name === dep)) {
          throw new Error(`Aurum Grid: module "${m.name}" requires "${dep}" to be registered first.`);
        }
      }
      registered.set(m.name, m);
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
  /** Mainly for tests. */
  unregisterAll(): void {
    registered.clear();
  },
};
