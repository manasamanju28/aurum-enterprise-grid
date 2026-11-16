// Compares Aurum Grid with AG Grid's public surface, item by item.
//
//   node scripts/ag-parity.mjs            writes docs/ag-grid-parity.md and prints the counts
//   node scripts/ag-parity.mjs --update   downloads the latest ag-grid-community, extracts its option,
//                                         column, API, row-node and event names into
//                                         docs/ag-grid-reference/ag-grid-<version>.json, then compares
//
// docs/ag-parity-map.json records AG names we support under another name ("alias") or that do not apply
// ("na", with the reason). Everything else must exist in Aurum Grid with the same name.
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const ts = require(join(root, 'node_modules/typescript'));
export const GROUPS = ['GridOptions', 'ColDef', 'ColGroupDef', 'GridApi', 'IRowNode', 'Column', 'events'];

function updateReference() {
  const dir = mkdtempSync(join(tmpdir(), 'agref-'));
  try {
    const file = execFileSync('npm', ['pack', 'ag-grid-community@latest', '--silent'], { cwd: dir, encoding: 'utf8' }).trim().split('\n').pop();
    execFileSync('tar', ['-xzf', file], { cwd: dir });
    const types = join(dir, 'package/dist/types/src');
    const version = JSON.parse(readFileSync(join(dir, 'package/package.json'), 'utf8')).version;
    execFileSync('node', [join(root, 'scripts/ag-reference-extract.cjs'), types], { cwd: dir, stdio: 'inherit' });
    const raw = JSON.parse(readFileSync(join(dir, 'ag.json'), 'utf8'));
    const out = { version, source: `ag-grid-community@${version} type definitions (dist/types/src)` };
    for (const k of GROUPS.slice(0, 6)) out[k] = raw[k].map((x) => ({ name: x.name, deprecated: x.deprecated, initial: x.initial, type: x.type }));
    const ev = readFileSync(join(types, 'eventTypes.d.ts'), 'utf8');
    out.events = [...(/_PUBLIC_EVENTS: readonly \[(.*?)\];/s.exec(ev)?.[1] ?? '').matchAll(/"(\w+)"/g)].map((m) => m[1]);
    writeFileSync(join(root, `docs/ag-grid-reference/ag-grid-${version}.json`), JSON.stringify(out, null, 1));
    console.log(`AG Grid ${version} reference saved`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The names Aurum Grid exposes, read from its TypeScript sources (core + enterprise + charts). */
export function ourSurface() {
  const R = join(root, 'packages');
  const prog = ts.createProgram([`${R}/core/src/index.ts`, `${R}/enterprise/src/index.ts`, `${R}/charts/src/index.ts`], {
    noEmit: true, skipLibCheck: true, target: 99, module: 199, moduleResolution: 100, jsx: 4, strict: true, baseUrl: R,
    paths: { '@aurum-grid/core': [`${R}/core/src/index.ts`], '@aurum-grid/enterprise': [`${R}/enterprise/src/index.ts`] },
  });
  const checker = prog.getTypeChecker();
  const names = (file, name, publicOnly) => {
    let decl;
    ts.forEachChild(prog.getSourceFile(file), (n) => {
      if ((ts.isInterfaceDeclaration(n) || ts.isClassDeclaration(n) || ts.isTypeAliasDeclaration(n)) && n.name?.text === name) decl = n;
    });
    return checker.getPropertiesOfType(checker.getTypeAtLocation(decl)).filter((p) => {
      if (!publicOnly) return true;
      const d = p.declarations?.[0];
      const f = d ? ts.getCombinedModifierFlags(d) : 0;
      return !(f & ts.ModifierFlags.Private) && !(f & ts.ModifierFlags.Protected);
    }).map((p) => p.name);
  };
  const t = readFileSync(`${R}/core/src/types.ts`, 'utf8');
  return {
    GridOptions: names(`${R}/core/src/types.ts`, 'GridOptions'),
    ColDef: names(`${R}/core/src/types.ts`, 'ColDef'),
    ColGroupDef: names(`${R}/core/src/types.ts`, 'ColGroupDef'),
    // what users can call: the GridApi interface, and the grid object createGrid returns
    // (the Grid class, with the methods enterprise / charts modules add to it)
    GridApi: [...new Set([...names(`${R}/core/src/api.ts`, 'GridApi'), ...names(`${R}/core/src/grid.ts`, 'Grid', true)])],
    IRowNode: names(`${R}/core/src/row-node.ts`, 'RowNode', true),
    Column: names(`${R}/core/src/column.ts`, 'Column', true),
    events: [...(/export type GridEventType =([\s\S]*?);/.exec(t)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]),
  };
}

export function latestReference() {
  const files = readdirSync(join(root, 'docs/ag-grid-reference')).filter((f) => /^ag-grid-[\d.]+\.json$/.test(f));
  files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return JSON.parse(readFileSync(join(root, 'docs/ag-grid-reference', files.at(-1)), 'utf8'));
}

/** Compare: returns per group the AG items with their status. */
export function compare(ref = latestReference(), ours = ourSurface()) {
  const map = JSON.parse(readFileSync(join(root, 'docs/ag-parity-map.json'), 'utf8'));
  // items that exist in our types but don't work yet: listed here and counted as missing until done
  const pending = JSON.parse(readFileSync(join(root, 'docs/ag-parity-pending.json'), 'utf8'));
  const result = {};
  for (const g of GROUPS) {
    const have = new Set(ours[g]);
    const items = g === 'events' ? ref.events.map((name) => ({ name, deprecated: false })) : ref[g];
    result[g] = items.map((it) => {
      const m = map[g]?.[it.name];
      let status = have.has(it.name) ? 'same' : m?.status ?? 'missing';
      if (status === 'alias' && m.ours && !String(m.ours).split(/[ ,]+/).every((n) => have.has(n.replace(/\(.*$/, '')))) status = 'missing';
      const p = pending[g]?.[it.name];
      if (p != null && status !== 'missing') return { ...it, status: 'pending', note: `Typed, not working yet${p ? `: ${p}` : ''}` };
      return { ...it, status, note: m?.note ?? (m?.ours ? `Aurum Grid: ${m.ours}` : '') };
    });
  }
  return result;
}

const TITLES = { GridOptions: 'Grid options', ColDef: 'Column properties (ColDef)', ColGroupDef: 'Column group properties (ColGroupDef)', GridApi: 'Grid API', IRowNode: 'Row node (IRowNode)', Column: 'Column (Column)', events: 'Events' };
const MARK = { same: '✓', alias: '✓ (other name)', na: '— n/a', missing: '✗ missing', pending: '✗ not working yet' };

export function report(ref = latestReference()) {
  const res = compare(ref);
  const counts = {};
  let md = `# AG Grid parity\n\nGenerated by \`node scripts/ag-parity.mjs\` from AG Grid ${ref.version}'s type definitions — do not edit by hand.\nEvery public option, column property, API method, row-node member, column method and event is listed. Deprecated AG Grid items are shown but not counted.\n\n`;
  let summary = '| Area | AG Grid items | Same name | Other name | Not applicable | Missing (incl. not working yet) |\n| --- | ---: | ---: | ---: | ---: | ---: |\n';
  let body = '';
  for (const g of GROUPS) {
    const live = res[g].filter((x) => !x.deprecated);
    const c = { total: live.length, same: 0, alias: 0, na: 0, missing: 0 };
    for (const x of live) c[x.status === 'pending' ? 'missing' : x.status]++;
    counts[g] = c;
    summary += `| ${TITLES[g]} | ${c.total} | ${c.same} | ${c.alias} | ${c.na} | ${c.missing} |\n`;
    body += `\n## ${TITLES[g]}\n\n| AG Grid | Aurum Grid | Note |\n| --- | --- | --- |\n`;
    for (const x of res[g]) body += `| \`${x.name}\`${x.deprecated ? ' (deprecated)' : ''} | ${MARK[x.status]} | ${x.note.replace(/\|/g, '\\|')} |\n`;
  }
  md += summary + body;
  return { md, counts, res };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--update')) updateReference();
  const { md, counts } = report();
  writeFileSync(join(root, 'docs/ag-grid-parity.md'), md);
  for (const [g, c] of Object.entries(counts)) console.log(`${g.padEnd(12)} total ${c.total}  same ${c.same}  alias ${c.alias}  n/a ${c.na}  missing ${c.missing}`);
}
