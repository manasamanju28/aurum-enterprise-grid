import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
// @ts-expect-error plain .mjs script without types
import { report } from '../../../scripts/ag-parity.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('AG Grid parity', () => {
  const { md, counts } = report() as { md: string; counts: Record<string, { missing: number }> };

  it('docs/ag-grid-parity.md is up to date (run node scripts/ag-parity.mjs)', () => {
    expect(readFileSync(join(root, 'docs/ag-grid-parity.md'), 'utf8')).toBe(md);
  });

  it('the missing count never goes up (target: 0 everywhere)', () => {
    const baseline = JSON.parse(readFileSync(join(root, 'docs/ag-parity-baseline.json'), 'utf8')) as Record<string, number>;
    for (const [group, c] of Object.entries(counts)) expect(c.missing, group).toBeLessThanOrEqual(baseline[group]);
  });
});
