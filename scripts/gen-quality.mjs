#!/usr/bin/env node
// Collects the newest evidence file of each kind in docs/evidence/ into apps/demo/src/generated/quality.json,
// which the site's "Quality & speed" page renders. Only measured results go in: nothing here is typed by hand.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIR = join(ROOT, 'docs/evidence');
const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const latest = (prefix) => {
  const f = files.filter((x) => x.startsWith(prefix + '-')).at(-1);
  return f ? { file: `docs/evidence/${f}`, date: /(\d{4}-\d{2}-\d{2})/.exec(f)?.[1] ?? null, data: JSON.parse(readFileSync(join(DIR, f), 'utf8')) } : null;
};

const soak = latest('soak-30min');
const out = {
  benchmark: latest('benchmark'),
  soak: soak && { ...soak, data: { ...soak.data, samples: soak.data.samples.map((s) => ({ t: s.t, heapMB: s.heapMB, nodes: s.nodes })) } },
  lifecycle: latest('lifecycle-200'),
  frameworks: latest('framework-matrix'),
  size: latest('size'),
  coverage: latest('coverage'),
  mutation: latest('mutation'),
  tests: latest('tests'),
};
mkdirSync(join(ROOT, 'apps/demo/src/generated'), { recursive: true });
writeFileSync(join(ROOT, 'apps/demo/src/generated/quality.json'), JSON.stringify(out, null, 1) + '\n');
console.log('quality.json:', Object.entries(out).map(([k, v]) => `${k}${v ? '' : ' (missing)'}`).join(', '));
