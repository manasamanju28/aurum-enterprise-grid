import { PageHeader, Panel, Icon } from '../components';
import { CodeBlock } from '../playground';
import { FrameworkTabs } from '../frameworks';
import { SITE } from '../site-config';

const STEPS: Array<{ title: string; text: string; code: string; label: string }> = [
  {
    title: 'Install',
    text: 'The core grid, plus the wrapper for your framework if you use one. Free under the MIT licence.',
    code: `npm install @aurum-grid/core
# React:   npm install @aurum-grid/react
# Angular: npm install @aurum-grid/angular
# Vue:     npm install @aurum-grid/vue`,
    label: 'Install command',
  },
  {
    title: 'Create a grid',
    text: 'Columns and rows are plain objects: describe your columns, hand over your data, done.',
    code: `import { createGrid } from '@aurum-grid/core';
import '@aurum-grid/core/styles.css';

createGrid(document.querySelector('#grid'), {
  columnDefs: [
    { field: 'name', filter: 'text' },
    { field: 'price', type: 'numericColumn', editable: true },
  ],
  rowData: [{ name: 'Widget', price: 12 }, { name: 'Gadget', price: 30 }],
  pagination: true,
});`,
    label: 'Grid code',
  },
  {
    title: 'Add the advanced features',
    text: 'Grouping, pivoting, server-side rows, Excel, ranges, tool panels and governance are in a second package. Also free: no sign-up, no key, no trial.',
    code: `npm install @aurum-grid/enterprise

import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise();   // once, before you create grids`,
    label: 'Advanced features install',
  },
  {
    title: 'Use them',
    text: 'Your grid code stays the same; options such as row grouping now switch on.',
    code: `createGrid(el, {
  columnDefs: [
    { field: 'region', rowGroup: true, hide: true },
    { field: 'amount', aggFunc: 'sum' },
  ],
  rowData,
});`,
    label: 'Grouping example',
  },
];

export default function GetStartedPage() {
  return (
    <div className="stack">
      <PageHeader title="Get started">
        A working grid in a couple of minutes. Every package is free and open source (MIT).
      </PageHeader>

      <ol className="onboard-steps" data-testid="get-started-steps">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <div className="onboard-num" aria-hidden="true">{i + 1}</div>
            <div className="onboard-body">
              <h2>{s.title}</h2>
              <p>{s.text}</p>
              <CodeBlock code={s.code} label={s.label} />
            </div>
          </li>
        ))}
      </ol>
      <Panel title="Using React, Angular, Vue or a web component?"><FrameworkTabs /></Panel>
      <Panel title="See the core package on its own">
        <p className="hint">Open this website with only <code>@aurum-grid/core</code>: exactly what step 2 gives you, before you add the advanced features.</p>
        <div className="toolbar"><a className="btn" href={`${location.pathname}?edition=community#/trades`} data-testid="open-community-preview">Open the core-only preview</a></div>
      </Panel>
      <Panel title="Like it?" description="Aurum Grid stays free because people star it, share it and sponsor it.">
        <div className="toolbar">
          <a className="btn btn-primary" href={SITE.githubUrl} target="_blank" rel="noopener noreferrer"><Icon name="star" />Star on GitHub</a>
          <a className="btn" href="#/sponsor"><Icon name="heart" />Sponsor</a>
        </div>
      </Panel>
    </div>
  );
}
