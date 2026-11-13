#!/usr/bin/env node
/**
 * Software Bill of Materials (CycloneDX 1.5 JSON) for the published packages.
 * Banks ask vendors for an SBOM as part of third-party ICT risk management (e.g. under DORA).
 *
 *   node scripts/sbom.mjs            → sbom.cdx.json
 *   node scripts/sbom.mjs out.json
 *
 * Lists every @aurum-grid package, its SHA-256 (hash of its built entry file), the dependencies
 * between them, and optional peer frameworks. Aurum Grid has no third-party runtime dependencies;
 * the script fails if one appears, so the claim stays true.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const out = process.argv[2] ?? join(root, 'sbom.cdx.json');
const pkgs = readdirSync(join(root, 'packages'))
  .map((d) => ({ dir: join(root, 'packages', d), json: JSON.parse(readFileSync(join(root, 'packages', d, 'package.json'), 'utf8')) }))
  .filter((p) => !p.json.private);
const ours = new Set(pkgs.map((p) => p.json.name));
const purl = (name, version) => `pkg:npm/${name.replace('@', '%40')}@${version}`;

const components = [];
const dependencies = [];
const peers = new Map();
for (const { dir, json } of pkgs) {
  const deps = Object.keys(json.dependencies ?? {});
  const third = deps.filter((d) => !ours.has(d));
  if (third.length) {
    console.error(`${json.name} has third-party runtime dependencies: ${third.join(', ')} — add them to the SBOM deliberately.`);
    process.exit(1);
  }
  const entry = [json.main, 'dist/index.js'].map((f) => f && join(dir, f)).find((f) => f && existsSync(f));
  const hashes = entry ? [{ alg: 'SHA-256', content: createHash('sha256').update(readFileSync(entry)).digest('hex') }] : undefined;
  components.push({
    type: 'library', 'bom-ref': purl(json.name, json.version), name: json.name, version: json.version,
    description: json.description, purl: purl(json.name, json.version), hashes,
    licenses: [json.license === 'MIT' ? { license: { id: 'MIT' } } : { license: { name: 'Aurum Grid Enterprise Licence — see LICENSE.md' } }],
    externalReferences: json.repository?.url ? [{ type: 'vcs', url: json.repository.url.replace(/^git\+/, '') }] : undefined,
  });
  dependencies.push({ ref: purl(json.name, json.version), dependsOn: deps.map((d) => purl(d, pkgs.find((p) => p.json.name === d).json.version)) });
  for (const [name, range] of Object.entries(json.peerDependencies ?? {})) peers.set(name, range);
}
for (const [name, range] of peers) {
  components.push({ type: 'framework', 'bom-ref': `pkg:npm/${name}`, name, version: range, scope: 'optional', description: 'Peer dependency, supplied by your application (only for the matching framework wrapper)' });
}

const root0 = pkgs.find((p) => p.json.name === 'aurum-grid')?.json;
const bom = {
  bomFormat: 'CycloneDX', specVersion: '1.5', serialNumber: `urn:uuid:${randomUUID()}`, version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: { type: 'library', name: 'aurum-grid', version: root0?.version, purl: purl('aurum-grid', root0?.version) },
    tools: { components: [{ type: 'application', name: 'aurum-grid scripts/sbom.mjs' }] },
  },
  components, dependencies,
};
writeFileSync(out, JSON.stringify(bom, null, 2) + '\n');
console.log(`SBOM: ${components.length} components → ${out}`);
