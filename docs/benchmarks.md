# Benchmarks

## Server-side row model: 1M and 2M rows

The *Big data* page on the website (`#/big-data`) has a **Run** button that measures these steps in
your own browser. Run it there for numbers on your hardware; the table below is one run.

**Machine:** 2-core Intel Xeon @ 2.30 GHz cloud VM, 7 GB RAM, headless Chromium 153, Linux.
**Date:** 12 November 2026. Each step starts with an empty cache and no network delay.

The "server" is JavaScript in the same tab, holding the records column by column in typed arrays.
In production a database does the grouping, sorting and filtering, so those rows depend on your
database; the two **Grid** rows are the grid's own cost and do not grow with the data set.

| Step | 1,000,000 cases | 2,000,000 cases |
| --- | ---: | ---: |
| Generate cases (typed arrays) | 223 ms | 375 ms |
| Group by region (count + sum per group) | 62 ms | 75 ms |
| Open a group: EMEA › High, first 100 cases | 50 ms | 159 ms |
| Sort inside that group by exposure | 46 ms | 101 ms |
| Filter everything (status = Escalated), regroup | 46 ms | 99 ms |
| Sort all cases, no grouping | 415 ms | 1,021 ms |
| **Grid:** jump to the middle row, fetch its block, render | 20 ms | 31 ms |
| **Grid:** 10,000 random row lookups by display index | 13 ms | 16 ms |

What the browser holds: only loaded blocks (100 rows each by default) and one small entry per
open group. Display indexes are resolved with a binary search over the open groups, so jumping to
row 1,000,000 costs the same as jumping to row 100.

## Client-side row model: 100,000 rows

From the unit tests (`packages/core/test/grid.test.ts`, jsdom, so slower than a real browser):
sorting and filtering 100,000 rows finishes in under 4 s on this machine, typically 1–1.5 s, and
fewer than 80 row elements exist in the DOM at any time. For more rows than that, use the
server-side row model.

## Reproduce

```bash
pnpm --filter @aurum-grid/demo build && pnpm --filter @aurum-grid/demo preview
# open http://localhost:4173/#/big-data, pick 1,000,000 or 2,000,000 rows, press Run
pnpm vitest run packages/core/test/server-side.test.ts   # includes a 1,000,000-row test
```
