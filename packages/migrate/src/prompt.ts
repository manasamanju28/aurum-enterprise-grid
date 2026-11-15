import type { MigrationWarning } from './index.js';

export type Framework = 'react' | 'angular' | 'vue' | 'vanilla';

export interface ProjectReport {
  /** Frameworks found in package.json. */
  frameworks: Framework[];
  /** AG Grid packages found in package.json (name → version range). */
  agGridPackages: Record<string, string>;
  /** AG Grid Enterprise is installed or imported, so the project needs Aurum Grid Enterprise. */
  usesEnterprise: boolean;
  /** Files that mention AG Grid, with what the codemod did and what it left. */
  files: Array<{ path: string; changes: number; warnings: MigrationWarning[] }>;
  /** True when the codemod has already written its changes (`--write`). */
  wrote: boolean;
  /** Commands found in package.json scripts, used for the checks. */
  scripts: { build?: string; test?: string; typecheck?: string; lint?: string };
}

const PACKAGE_FOR: Record<Framework, string> = {
  react: '@aurum-grid/react',
  angular: '@aurum-grid/angular',
  vue: '@aurum-grid/vue',
  vanilla: '@aurum-grid/core',
};

/** Read what we need from a package.json object. */
export function reportFromPackageJson(pkg: Record<string, any>): Pick<ProjectReport, 'frameworks' | 'agGridPackages' | 'usesEnterprise' | 'scripts'> {
  const deps: Record<string, string> = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const ag = Object.fromEntries(Object.entries(deps).filter(([n]) => /^(ag-grid|@ag-grid-|ag-charts)/.test(n)));
  const frameworks: Framework[] = [];
  if (deps['ag-grid-react'] || deps.react) frameworks.push('react');
  if (deps['ag-grid-angular'] || deps['@angular/core']) frameworks.push('angular');
  if (deps['ag-grid-vue3'] || deps['ag-grid-vue'] || deps.vue) frameworks.push('vue');
  if (!frameworks.length) frameworks.push('vanilla');
  const s = pkg.scripts ?? {};
  return {
    frameworks,
    agGridPackages: ag,
    usesEnterprise: Object.keys(ag).some((n) => /enterprise|charts-enterprise/.test(n)),
    scripts: { build: s.build && 'build', test: s.test && 'test', typecheck: s.typecheck && 'typecheck', lint: s.lint && 'lint' },
  };
}

/**
 * One prompt an AI coding agent (Claude Code, Cursor, Copilot, …) can follow to finish moving this
 * project from AG Grid to Aurum Grid: what the codemod already did, every place it left for a
 * person, the exact packages to install, and how to check the result.
 */
export function buildMigrationPrompt(r: ProjectReport, pm = 'npm'): string {
  const add = pm === 'npm' ? 'npm install' : `${pm} add`;
  const remove = pm === 'npm' ? 'npm uninstall' : `${pm} remove`;
  const run = (s: string) => (pm === 'npm' ? `npm run ${s}` : `${pm} ${s}`);
  const pkgs = [...new Set(['@aurum-grid/core', ...r.frameworks.map((f) => PACKAGE_FOR[f]), ...(r.usesEnterprise ? ['@aurum-grid/enterprise'] : [])])];
  if (Object.keys(r.agGridPackages).some((n) => n.startsWith('ag-charts'))) pkgs.push('@aurum-grid/charts');
  const withWarnings = r.files.filter((f) => f.warnings.length);
  const totalWarnings = withWarnings.reduce((a, f) => a + f.warnings.length, 0);
  const checks = [r.scripts.typecheck, r.scripts.lint, r.scripts.build, r.scripts.test].filter(Boolean).map((s) => `\`${run(s!)}\``);

  const lines: string[] = [];
  lines.push(
    '# Task: finish migrating this project from AG Grid to Aurum Grid',
    '',
    'You are working in this repository. Replace AG Grid with Aurum Grid so the app behaves exactly as before. ' +
      'Aurum Grid keeps AG Grid\'s option names, column definitions, events and most API methods, so most code should not change. ' +
      'Work through the steps in order and stop to ask me before deleting features or data.',
    '',
    '## Rules',
    '- Change only what the migration needs. Do not refactor, rename or reformat unrelated code.',
    '- Keep column definitions, renderers, editors, value getters/formatters and event handlers as they are unless a step says otherwise.',
    '- When unsure about an API, read the types in `node_modules/@aurum-grid/core/dist/*.d.ts` (they mirror AG Grid\'s names) and the package READMEs. Do not invent methods.',
    '- Never commit licence keys. Read them from an environment variable.',
    '',
    '## 1. Packages',
    `Remove: \`${remove} ${Object.keys(r.agGridPackages).join(' ') || '(the ag-grid packages)'}\``,
    `Install: \`${add} ${pkgs.join(' ')}\``,
  );
  if (r.usesEnterprise) {
    lines.push(
      '',
      'This project uses AG Grid Enterprise features, so it needs Aurum Grid Enterprise (30-day free trial, then a licence key).',
      'Once, at app start-up (before any grid is created), add:',
      '```ts',
      "import { registerEnterprise } from '@aurum-grid/enterprise';",
      "import '@aurum-grid/enterprise/styles.css';",
      'registerEnterprise({ licenseKey: import.meta.env.VITE_AURUM_KEY }); // or process.env.AURUM_KEY; the key is optional during the trial',
      '```',
      'Remove `LicenseManager.setLicenseKey(<AG Grid key>)` and `ModuleRegistry.registerModules([AllEnterpriseModule…])` calls; `registerEnterprise` replaces them.',
    );
  } else {
    lines.push('', 'No AG Grid Enterprise packages were found, so the free, MIT-licensed Aurum Grid Community is enough.');
  }
  lines.push(
    '',
    '## 2. Automatic rewrite',
    r.wrote
      ? `Already done: \`npx @aurum-grid/migrate --write\` updated ${r.files.filter((f) => f.changes).length} file(s) (imports, components, CSS, filter names, columnApi calls). Review the diff with \`git diff\`.`
      : 'Run `npx @aurum-grid/migrate --write .` and review the diff with `git diff`. It rewrites imports, components (AgGridReact → AurumGrid), stylesheets, theme classes, filter names and columnApi calls.',
    '',
    r.files.length ? `## 3. Places the rewrite left for you (${totalWarnings})` : '## 3. Places the rewrite left for you',
  );
  if (!r.files.length && !r.wrote) lines.push('The rewrite prints every line it could not convert safely as `⚠ file:line message`. Handle each one before step 4.');
  else if (!withWarnings.length) lines.push('None. Go to step 4.');
  for (const f of withWarnings) {
    lines.push(`- \`${f.path}\``);
    for (const w of f.warnings) lines.push(`  - line ${w.line}: ${w.message}`);
  }
  lines.push(
    '',
    '## 4. Things to check by hand',
    '- Stylesheets: import `@aurum-grid/core/styles.css` once (and `@aurum-grid/enterprise/styles.css` for Enterprise). Replace AG Grid theme classes with `theme: \'light\' | \'dark\' | …` or a theme object: `themeQuartz`, `themeAlpine` and `themeBalham` are exported by `@aurum-grid/core` as the nearest built-in looks, and `.withParams({ accentColor, backgroundColor, headerBackgroundColor, spacing, … })` accepts AG Grid\'s common parameter names.',
    '- Container size: the grid fills its container, so the element must have a height (as with AG Grid).',
    '- Custom CSS that targets `.ag-…` classes: map it to the matching `.agr-…` classes in the rendered DOM, or to theme variables.',
    '- Tests that query `.ag-…` selectors or AG Grid internals: switch them to roles and labels (rows are `role="row"`, cells `role="gridcell"`).',
    '',
    '## 5. Verify',
    checks.length ? `Run ${checks.join(', ')} and fix every error.` : 'Build and run the app and fix every error.',
    '- Open every screen with a grid: data loads, sorting, filtering, editing, selection, grouping and export work as before.',
    '- Search the code: `grep -rn "ag-grid\\|AgGrid\\|ag-theme" src` must find nothing except comments you chose to keep.',
    '',
    '## 6. Report',
    'Finish with a short list: files changed, anything you could not migrate and why, and anything I should test by hand.',
  );
  return lines.join('\n');
}
