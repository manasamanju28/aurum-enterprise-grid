#!/usr/bin/env node
/**
 * One-command release:   pnpm release 0.3.1
 *  1. sets the version in every package.json (packages, demo, root) and the MCP server info
 *  2. adds a CHANGELOG heading if the version has none
 *  3. with --tag: commits "Release vX.Y.Z" and creates the git tag
 * Then push:  git push origin main --follow-tags   → GitHub Actions publishes to npm,
 * and Netlify redeploys the website.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [version, ...flags] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
  console.error('Usage: pnpm release <version> [--tag]   e.g. pnpm release 0.3.1 --tag');
  process.exit(1);
}
const root = process.cwd();
const files = ['package.json', 'apps/demo/package.json', ...readdirSync('packages').map((p) => `packages/${p}/package.json`)].filter((f) => existsSync(f));
const current = JSON.parse(readFileSync('packages/core/package.json', 'utf8')).version;
const cmp = (a, b) => a.split(/[.-]/).slice(0, 3).map(Number).reduce((r, n, i) => r || n - Number(b.split(/[.-]/)[i]), 0);
if (cmp(version, current) <= 0 && !flags.includes('--force')) {
  console.error(`Version ${version} must be greater than the current ${current} (use --force to override).`);
  process.exit(1);
}
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  writeFileSync(f, text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));
}
const mcp = 'packages/mcp/src/index.ts';
writeFileSync(mcp, readFileSync(mcp, 'utf8').replace(/(serverInfo: \{ name: 'aurum-grid-mcp', version: ')[^']+(')/, `$1${version}$2`));
const main = 'apps/demo/src/main.tsx';
if (existsSync(main)) writeFileSync(main, readFileSync(main, 'utf8').replace(/(Aurum Grid · free and open source · v)[\d.]+(-[0-9A-Za-z.-]+)?/, `$1${version}`));
const log = join(root, 'CHANGELOG.md');
const changelog = existsSync(log) ? readFileSync(log, 'utf8') : '# Changelog\n';
if (!changelog.includes(`## ${version}`)) {
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(log, changelog.replace(/^# Changelog\n/, `# Changelog\n\n## ${version} — ${today}\n\n- Describe what changed.\n`));
}
console.log(`Set version ${current} → ${version} in ${files.length} package files.`);
if (flags.includes('--tag')) {
  execFileSync('git', ['add', '-A'], { stdio: 'inherit' });
  execFileSync('git', ['commit', '-m', `Release v${version}`], { stdio: 'inherit' });
  execFileSync('git', ['tag', `v${version}`], { stdio: 'inherit' });
  console.log(`Committed and tagged v${version}. Now run:  git push origin main --follow-tags`);
} else {
  console.log(`Next: review CHANGELOG.md, then  git commit -am "Release v${version}" && git tag v${version} && git push origin main --follow-tags`);
}
