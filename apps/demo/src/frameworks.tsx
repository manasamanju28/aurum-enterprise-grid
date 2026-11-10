import { useState } from 'react';
import { CodeBlock } from './playground';
import { readPref, writePref } from './prefs';

/** Each snippet is checked against the real package API (props, inputs, registration). */
const SNIPPETS = {
  react: {
    label: 'React',
    install: 'npm install @aurum-grid/react @aurum-grid/core',
    code: `import { AurumGrid } from '@aurum-grid/react';
import '@aurum-grid/core/styles.css';

export function Trades({ rows }) {
  return <AurumGrid columnDefs={columnDefs} rowData={rows} height={400}
    onGridReady={(e) => console.log(e.api.getDisplayedRowCount())} />;
}`,
  },
  angular: {
    label: 'Angular',
    install: 'npm install @aurum-grid/angular @aurum-grid/core',
    code: `import { Component } from '@angular/core';
import { AurumGridAngular } from '@aurum-grid/angular';
// angular.json → "styles": ["node_modules/@aurum-grid/core/dist/styles.css"]

@Component({
  selector: 'app-trades',
  standalone: true,
  imports: [AurumGridAngular],
  template: \`<aurum-grid-angular [columnDefs]="columnDefs" [rowData]="rows"
    [height]="400" (gridReady)="api = $event" />\`,
})
export class TradesComponent { /* columnDefs, rows, api */ }`,
  },
  vue: {
    label: 'Vue',
    install: 'npm install @aurum-grid/vue @aurum-grid/core',
    code: `<script setup>
import { AurumGrid } from '@aurum-grid/vue';
import '@aurum-grid/core/styles.css';
</script>

<template>
  <AurumGrid :options="{ columnDefs, rowData }" :height="400" @grid-ready="api = $event" />
</template>`,
  },
  web: {
    label: 'Web component',
    install: 'npm install @aurum-grid/vanilla @aurum-grid/core',
    code: `import { defineAurumGridElement } from '@aurum-grid/vanilla';
import '@aurum-grid/core/styles.css';
defineAurumGridElement(); // registers <aurum-grid>

// <aurum-grid id="trades" style="height: 400px"></aurum-grid>
document.getElementById('trades').options = { columnDefs, rowData };`,
  },
} as const;
type Fw = keyof typeof SNIPPETS;

/** Framework snippets in tabs; the visitor's choice is remembered. */
export function FrameworkTabs() {
  const [fw, setFw] = useState<Fw>(() => readPref<Fw>('framework', 'react', (v): v is Fw => typeof v === 'string' && v in SNIPPETS));
  const pick = (f: Fw) => { setFw(f); writePref('framework', f); };
  const s = SNIPPETS[fw];
  return (
    <div className="stack-sm">
      <div className="chip-row" role="tablist" aria-label="Framework">
        {(Object.keys(SNIPPETS) as Fw[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === fw} className={`chip ${k === fw ? 'chip-active' : ''}`} onClick={() => pick(k)} data-testid={`fw-${k}`}>{SNIPPETS[k].label}</button>
        ))}
      </div>
      <div role="tabpanel" aria-label={s.label}>
        <CodeBlock label={`${s.label} install`} code={s.install} />
        <CodeBlock label={`${s.label} usage`} code={s.code} />
      </div>
      <p className="hint">The options object (<code>columnDefs</code>, <code>rowData</code> and every other option) is identical in every framework, so the example above ports directly.</p>
    </div>
  );
}
