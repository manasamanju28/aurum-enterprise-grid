# Evidence

Measured results behind the website's **Quality and speed** page (`#/quality`). `node scripts/gen-quality.mjs`
copies the newest file of each kind into `apps/demo/src/generated/quality.json`; nothing on that page is typed by hand.

| File | What | How to reproduce |
|---|---|---|
| `benchmark-*.json` | First render, sort, filter, group, scrolling and live updates at 10k / 100k / 1M rows (median of 5 runs, 3 at 1M) | `pnpm build && BENCH=1 npx playwright test e2e/benchmark.spec.ts --project=desktop` |
| `soak-30min-*.json` | 30 minutes, 10,000 rows, 1,000 price changes a second while sorting, filtering, grouping and scrolling; memory and DOM sampled after GC | `SOAK_MINUTES=30 npx playwright test e2e/soak.spec.ts --project=desktop` |
| `lifecycle-200-*.json` | 200 grids created and destroyed: memory, DOM nodes, event listeners before and after | `npx playwright test e2e/soak.spec.ts --project=desktop` |
| `framework-matrix-*.json` | Adapter tests against React 18.2 / 18.3 / 19.0 / 19.x, Vue 3.3 / 3.4 / 3.5, Angular 20 / 21 / 22 | `pnpm build && node scripts/framework-matrix.mjs` |
| `size-*.json` | Minified and gzipped size per package | `pnpm size` |
| `coverage-*.json` | Unit-test coverage | `pnpm coverage` |
| `mutation-*.json` | Stryker mutation score for the expression evaluator, CSV/clipboard export and licence verification | `pnpm mutation` (about 30 minutes) |
| `tests-*.json` | Test counts and which browsers have run them | counted from the runs |

Measured in headless Chromium on a shared 2-core, 8 GB Linux machine without a GPU (the exact machine is recorded in each file). Faster desktops give better
numbers; please run the scripts on your own hardware. Firefox, WebKit and Edge runs are set up in
`.github/workflows/browsers.yml` and start when the repository is on GitHub.
