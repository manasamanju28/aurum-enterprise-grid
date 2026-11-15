const ts = require(require('path').join(__dirname, '../node_modules/typescript'));
const root = process.argv[2];
const entry = root + '/main.d.ts';
const prog = ts.createProgram([entry], { noEmit: true, skipLibCheck: true });
const checker = prog.getTypeChecker();
const want = { GridOptions: 'entities/gridOptions.d.ts', ColDef: 'entities/colDef.d.ts', ColGroupDef: 'entities/colDef.d.ts', GridApi: 'api/gridApi.d.ts', IRowNode: 'interfaces/iRowNode.d.ts', Column: 'interfaces/iColumn.d.ts' };
const out = {};
for (const [name, file] of Object.entries(want)) {
  const sf = prog.getSourceFile(root + '/' + file);
  if (!sf) { out[name] = 'NOFILE'; continue; }
  let decl;
  ts.forEachChild(sf, (n) => { if ((ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) && n.name.text === name) decl = n; });
  if (!decl) { out[name] = 'NODECL'; continue; }
  const type = checker.getTypeAtLocation(decl);
  out[name] = checker.getPropertiesOfType(type).map((p) => {
    const tags = p.getJsDocTags(checker).map((t) => t.name);
    const doc = ts.displayPartsToString(p.getDocumentationComment(checker)).split('\n')[0].slice(0, 140);
    const d = p.declarations?.[0];
    const typeStr = d ? checker.typeToString(checker.getTypeOfSymbolAtLocation(p, d)).slice(0, 160) : '';
    return { name: p.name, deprecated: tags.includes('deprecated'), initial: tags.includes('initial'), doc, type: typeStr };
  });
}
// events
const ev = prog.getSourceFile(root + '/eventTypes.d.ts');
out.events = ev ? [...ev.text.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1]) : [];
require('fs').writeFileSync(process.cwd() + '/ag.json', JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out)) console.log(k, Array.isArray(v) ? v.length : v);
