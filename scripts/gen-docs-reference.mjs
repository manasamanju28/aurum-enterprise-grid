#!/usr/bin/env node
/**
 * Builds the API reference shown on the website's Docs pages from the real TypeScript types, so the
 * docs can never drift from the code. Reads GridOptions, ColDef, ColGroupDef, GridApi and the grid
 * events (including what the Enterprise, Charts and AI packages add) and writes
 * apps/demo/src/generated/api-reference.json.
 *
 *   node scripts/gen-docs-reference.mjs
 */
import ts from 'typescript';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entries = ['core', 'enterprise', 'charts', 'ai'].map((p) => join(root, 'packages', p, 'src', 'index.ts'));
const program = ts.createProgram(entries, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  skipLibCheck: true,
  jsx: ts.JsxEmit.ReactJSX,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  paths: { '@aurum-grid/*': [join(root, 'packages', '*', 'src', 'index.ts')] },
  baseUrl: root,
});
const checker = program.getTypeChecker();
const coreTypes = program.getSourceFile(join(root, 'packages/core/src/types.ts'));
const coreApi = program.getSourceFile(join(root, 'packages/core/src/api.ts'));
if (!coreTypes || !coreApi) throw new Error('core sources not found');

/** Our docs describe Aurum Grid on its own terms: drop asides that point at other products. */
function clean(text) {
  let t = text.replace(/\r/g, '').trim();
  t = t.replace(/^Aurum Grid extra:\s*/i, '');
  t = t.replace(/\b\d{2}\+ style:\s*/g, '');
  t = t.replace(/\s*\((?:[^()]*\bAG\b[^()]*)\)/g, ''); // "(AG Grid Note)"
  t = t.replace(/,?\s*like AG Grid'?s?[^.,;]*/gi, '');
  t = t.replace(/\bAG Grid:\s*/g, '');
  t = t.replace(/\bAG Grid'?s?\s+/g, '');
  t = t.replace(/\(\s*\)/g, '');
  // any sentence still naming it goes
  t = t.split(/(?<=[.!?])\s+/).filter((s) => !/\bAG\b|ag-grid/i.test(s)).join(' ');
  return t.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').trim();
}

function pkgOf(decl) {
  const rel = relative(join(root, 'packages'), decl.getSourceFile().fileName).split(sep);
  return rel[0];
}

function typeText(decl, sym) {
  if (decl && (ts.isPropertySignature(decl) || ts.isMethodSignature(decl)) && decl.type) {
    if (ts.isMethodSignature(decl)) {
      const params = decl.parameters.map((p) => p.getText()).join(', ');
      return `(${params}) => ${decl.type.getText()}`;
    }
    return decl.type.getText();
  }
  return checker.typeToString(checker.getTypeOfSymbolAtLocation(sym, decl ?? coreTypes), undefined, ts.TypeFormatFlags.NoTruncation);
}

function shorten(s) {
  const one = s.replace(/\s+/g, ' ').replace(/import\(['"][^'"]+['"]\)\./g, '');
  return one.length > 160 ? `${one.slice(0, 157)}…` : one;
}

function membersOf(name, file) {
  const decl = file.statements.find((s) => ts.isInterfaceDeclaration(s) && s.name.text === name);
  if (!decl) throw new Error(`${name} not found`);
  const type = checker.getDeclaredTypeOfSymbol(checker.getSymbolAtLocation(decl.name));
  const out = [];
  for (const sym of checker.getPropertiesOfType(type)) {
    const d = sym.declarations?.[0];
    if (!d) continue;
    const pkg = pkgOf(d);
    if (!['core', 'enterprise', 'charts', 'ai'].includes(pkg)) continue;
    const tags = sym.getJsDocTags(checker);
    const deprecated = tags.some((t) => t.name === 'deprecated');
    const doc = clean(ts.displayPartsToString(sym.getDocumentationComment(checker)));
    out.push({
      name: sym.name,
      type: shorten(typeText(d, sym)),
      doc,
      package: pkg,
      optional: (sym.flags & ts.SymbolFlags.Optional) !== 0,
      ...(deprecated ? { deprecated: true } : {}),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const gridOptionsAll = membersOf('GridOptions', coreTypes);
let isEvent = (m) => /^on[A-Z]/.test(m.name) && gridEventNames.has(m.name[2].toLowerCase() + m.name.slice(3));

/** Every event name: the GridEventType union (core) plus names that other packages add to it. */
const eventAlias = coreTypes.statements.find((s) => ts.isTypeAliasDeclaration(s) && s.name.text === 'GridEventType');
const eventType = checker.getTypeAtLocation(eventAlias.name);
const gridEventNames = new Set((eventType.isUnion() ? eventType.types : [eventType]).filter((t) => t.isStringLiteral()).map((t) => t.value));
const callbackDocs = new Map(gridOptionsAll.filter((m) => /^on[A-Z]/.test(m.name)).map((m) => [m.name, m]));
const events = [...gridEventNames].sort().map((name) => {
  const callback = `on${name[0].toUpperCase()}${name.slice(1)}`;
  return { name, callback, doc: callbackDocs.get(callback)?.doc ?? '' };
});

/** Methods other packages add to the grid object (declare module ... interface Grid<T>). */
function augmentedGridMembers() {
  const out = [];
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile || !sf.fileName.includes(`${sep}packages${sep}`)) continue;
    const visit = (n) => {
      if (ts.isInterfaceDeclaration(n) && n.name.text === 'Grid' && n.parent && ts.isModuleBlock(n.parent)) {
        for (const m of n.members) {
          if (!m.name) continue;
          const sym = checker.getSymbolAtLocation(m.name);
          if (!sym) continue;
          const deprecated = sym.getJsDocTags(checker).some((t) => t.name === 'deprecated');
          if (deprecated) continue;
          out.push({ name: m.name.getText(), type: shorten(typeText(m, sym)), doc: clean(ts.displayPartsToString(sym.getDocumentationComment(checker))), package: pkgOf(m), optional: false });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

const reference = {
  generated: 'node scripts/gen-docs-reference.mjs',
  gridOptions: gridOptionsAll.filter((m) => !isEvent(m) && !m.deprecated),
  colDef: membersOf('ColDef', coreTypes).filter((m) => !m.deprecated),
  colGroupDef: membersOf('ColGroupDef', coreTypes).filter((m) => !m.deprecated),
  gridApi: dedupe([...membersOf('GridApi', coreApi).filter((m) => !m.deprecated), ...augmentedGridMembers()]),
  events,
};

function dedupe(list) {
  const seen = new Map();
  for (const m of list) if (!seen.has(m.name) || (!seen.get(m.name).doc && m.doc)) seen.set(m.name, m);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const outFile = join(root, 'apps/demo/src/generated/api-reference.json');
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(reference)}\n`);
const leaked = JSON.stringify(reference).match(/\bAG Grid\b/g);
console.log(`gridOptions ${reference.gridOptions.length} · colDef ${reference.colDef.length} · colGroupDef ${reference.colGroupDef.length} · gridApi ${reference.gridApi.length} · events ${events.length}${leaked ? ` · WARNING ${leaked.length} mentions left` : ''}`);
