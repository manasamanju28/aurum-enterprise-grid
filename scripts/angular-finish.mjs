// Runs after ng-packagr in packages/angular. Makes dist/ a complete, publishable package:
//  - replaces "workspace:*" with the real @aurum-grid/core version (npm can't resolve workspace links)
//  - drops publishConfig.directory (it only applies to the source package.json)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pkgDir = process.cwd();
const dist = join(pkgDir, 'dist', 'package.json');
const manifest = JSON.parse(readFileSync(dist, 'utf8'));
const coreVersion = JSON.parse(readFileSync(join(pkgDir, '..', 'core', 'package.json'), 'utf8')).version;
for (const field of ['dependencies', 'peerDependencies']) {
  for (const [name, range] of Object.entries(manifest[field] ?? {})) {
    if (String(range).startsWith('workspace:')) manifest[field][name] = name === '@aurum-grid/core' ? `^${coreVersion}` : String(range).replace('workspace:', '');
  }
}
delete manifest.publishConfig?.directory;
// ng-packagr always lists tslib; drop it when the built code doesn't use it (helpers are inlined),
// so the package keeps Aurum Grid's "no third-party runtime dependencies" guarantee.
const built = ['fesm2022', 'esm2022'].filter((d) => existsSync(join(pkgDir, 'dist', d))).flatMap((d) => readdirSync(join(pkgDir, 'dist', d)).filter((f) => f.endsWith('.mjs')).map((f) => readFileSync(join(pkgDir, 'dist', d, f), 'utf8')));
if (manifest.dependencies?.tslib && !built.some((code) => /from ['"]tslib['"]|require\(['"]tslib['"]\)/.test(code))) delete manifest.dependencies.tslib;
writeFileSync(dist, JSON.stringify(manifest, null, 2) + '\n');
console.log(`@aurum-grid/angular: dist/package.json ready (core ^${coreVersion})`);
