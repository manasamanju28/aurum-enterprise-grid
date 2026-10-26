# Architecture

```
@aurum-grid/license ─┐
                 ▼
@aurum-grid/core  (engine, no framework deps) ──► enterprise (modules via ModuleRegistry + grid.hooks)
     ▲   ▲                                 └► gantt (uses core grid)
     │   └── react / vue / vanilla adapters (mount/update/destroy, framework renderers)
charts, dashboard, ai — framework-free libraries; mcp uses ai + dashboard; migrate is standalone.
apps/demo consumes package sources through Vite aliases (no duplicated implementations).
```

**Core pipeline:** leaves → filter (column, quick, external, module hooks) → group or tree → aggregate → sort
(keys precomputed) → flatten (expanded groups, detail rows) → paginate → prefix-sum offsets → render window.

**Rendering:** one scroll container with a sticky header; rows absolutely positioned and recycled; pinned columns
counter-translated with `--agr-sl`; column virtualisation by x-range; focus via `aria-activedescendant`.

**Extension:** modules receive the `Grid` and use `grid.hooks` (cellMouseDown/Over, keyDown, cellClass,
statusBarItems, contextMenuItems, columnMenuItems, copyText, afterRender) and `addFilterHook`. Enterprise methods are
added to the instance and typed by declaration merging on `Grid`.
