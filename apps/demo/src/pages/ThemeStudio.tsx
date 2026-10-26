import { useMemo, useState } from 'react';
import { THEMES, THEME_NAMES, auditThemeContrast, contrastRatio, readableOn, themeToCssVars, type ColDef, type ThemeTokens } from '@aurum-grid/core';
import { AurumGrid } from '@aurum-grid/react';
import { copyText } from '../toast';
import { PageHeader, Panel, Select, Btn, Field, ChartView, ChartToolbar } from '../components';
import { makeTrades, type Trade } from '../data';
import { baseTokens, useTheme, BRAND_FONT } from '../theme';
import type { ChartType } from '@aurum-grid/charts';

const COLOR_TOKENS: Array<[keyof ThemeTokens, string]> = [
  ['fg', 'Foreground'], ['bg', 'Background'], ['rowBg', 'Row background'], ['rowAltBg', 'Alternate row'],
  ['headerBg', 'Header background'], ['headerFg', 'Header text'], ['accent', 'Accent'], ['accentFg', 'Text on accent'],
  ['border', 'Border'], ['selectedBg', 'Selected row'], ['muted', 'Muted text'], ['focus', 'Focus ring'],
];
const FONTS = [
  { value: BRAND_FONT, label: 'Hanken Grotesk' },
  { value: `"Inter", "Segoe UI", system-ui, sans-serif`, label: 'Inter / system' },
  { value: `Roboto, "Helvetica Neue", Arial, sans-serif`, label: 'Roboto' },
  { value: `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif`, label: 'Segoe UI' },
  { value: `Georgia, "Times New Roman", serif`, label: 'Georgia (serif)' },
  { value: `ui-monospace, Menlo, Consolas, monospace`, label: 'Monospace' },
];
const toHex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');

const cols: ColDef<Trade>[] = [
  { field: 'tradeId', headerName: 'Trade', width: 110, checkboxSelection: true, rowDrag: true },
  { field: 'desk', width: 110 }, { field: 'instrument', width: 130 },
  { field: 'quantity', type: 'numericColumn', width: 110 },
  { field: 'pnl', headerName: 'P&L', type: 'numericColumn', width: 110, cellClassRules: { 'num-pos': (p) => (p.value as number) > 0, 'num-neg': (p) => (p.value as number) < 0 } },
  { field: 'status', width: 110 },
];

export default function ThemeStudioPage() {
  const app = useTheme();
  const [base, setBase] = useState(app.custom ? 'aurum' : app.name);
  const [tokens, setTokens] = useState<ThemeTokens>(() => app.custom ? app.tokens : baseTokens(app.name));
  const [chartType, setChartType] = useState<ChartType>('column');
  const [copied, setCopied] = useState(false);
  const rows = useMemo(() => makeTrades(60, 5), []);
  const issues = auditThemeContrast(tokens);

  /** Selecting a base theme applies its full, coordinated token set — nothing from the previous theme survives. */
  const pickBase = (name: string) => {
    setBase(name);
    setTokens(baseTokens(name));
  };
  const set = (k: keyof ThemeTokens, v: string | number) => setTokens((t) => ({ ...t, [k]: v, name: `${base}-custom`, label: 'Custom' }));
  const css = useMemo(() => {
    const vars = themeToCssVars(tokens);
    return `.agr-root {\n${Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`;
  }, [tokens]);
  const pairs: Array<[string, string, string, number]> = [
    ['Row text', tokens.fg, tokens.rowBg, 4.5], ['Header text', tokens.headerFg, tokens.headerBg, 4.5],
    ['Accent text', tokens.accentFg, tokens.accent, 4.5], ['Selected row', tokens.fg, tokens.selectedBg, 4.5], ['Muted text', tokens.muted, tokens.bg, 4.5],
  ];
  const chartData = useMemo(() => ['FX', 'Rates', 'Credit', 'Equities', 'Commodities'].map((d) => ({ desk: d, pnl: rows.filter((r) => r.desk === d).reduce((s, r) => s + r.pnl, 0), risk: Math.round(rows.filter((r) => r.desk === d).reduce((s, r) => s + Math.abs(r.pnl), 0) * 0.4) })), [rows]);

  return (
    <div className="stack">
      <PageHeader title="Theme builder" actions={
        <>
          <Btn variant="primary" onClick={() => app.setCustom({ ...tokens })} data-testid="apply-app">Apply to whole app</Btn>
          {app.custom && <Btn onClick={() => app.setTheme(base)}>Use built-in theme</Btn>}
        </>
      }>
        Start from a built-in theme, adjust tokens, and check contrast live. Every colour is a CSS custom property, so the preview, charts and exported CSS always agree.
      </PageHeader>

      <div className="toolbar">
        <Select label="Theme:" value={THEMES[base] ? base : 'aurum'} onChange={(e) => pickBase(e.target.value)} data-testid="studio-theme"
          options={THEME_NAMES.map((n) => ({ value: n, label: THEMES[n].label }))} />
        <div className="swatches" role="group" aria-label="Built-in themes">
          {THEME_NAMES.map((n) => {
            const t = THEMES[n];
            return (
              <button key={n} type="button" className="swatch" aria-pressed={base === n} onClick={() => pickBase(n)} title={t.label}>
                <span className="swatch-chip" aria-hidden="true">
                  <span style={{ background: t.headerBg }} /><span style={{ background: t.accent }} /><span style={{ background: t.rowBg }} /><span style={{ background: t.fg }} />
                </span>
                {t.label.replace(/ \(.*\)/, '')}
              </button>
            );
          })}
        </div>
      </div>

      <div className="cols-side-main">
        <div className="stack">
          <Panel title="Colours" id="tok">
            <div className="token-list">
              {COLOR_TOKENS.map(([k, labelText]) => (
                <div className="token" key={k}>
                  <label htmlFor={`tok-${k}`}>{labelText}</label>
                  <input type="color" className="control" aria-label={`${labelText} colour picker`} value={toHex(String(tokens[k]))} onChange={(e) => set(k, e.target.value)} />
                  <input id={`tok-${k}`} className="control" value={String(tokens[k])} onChange={(e) => set(k, e.target.value)} spellCheck={false} />
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Type & density" id="type">
            <div className="stack" style={{ gap: 10 }}>
              <Select label="Font:" value={FONTS.find((f) => f.value === tokens.font)?.value ?? ''} onChange={(e) => set('font', e.target.value)}
                options={[...(FONTS.some((f) => f.value === tokens.font) ? [] : [{ value: '', label: 'Theme default' }]), ...FONTS]} />
              <Field label={`Font size: ${tokens.fontSize}px`}>{(id) => <input id={id} type="range" min={11} max={17} value={tokens.fontSize} onChange={(e) => set('fontSize', Number(e.target.value))} />}</Field>
              <Field label={`Row height: ${tokens.rowHeight}px`}>{(id) => <input id={id} type="range" min={24} max={56} value={tokens.rowHeight} onChange={(e) => set('rowHeight', Number(e.target.value))} />}</Field>
              <Field label={`Header height: ${tokens.headerHeight}px`}>{(id) => <input id={id} type="range" min={28} max={64} value={tokens.headerHeight} onChange={(e) => set('headerHeight', Number(e.target.value))} />}</Field>
              <Field label={`Corner radius: ${tokens.radius}px`}>{(id) => <input id={id} type="range" min={0} max={14} value={tokens.radius} onChange={(e) => set('radius', Number(e.target.value))} />}</Field>
            </div>
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Live preview" id="preview" actions={<span className="hint" style={{ margin: 0 }}>Right-click a cell to preview the themed context menu</span>}>
            <div style={{ height: 380 }} data-testid="studio-preview">
              <AurumGrid<Trade> theme={tokens} height="100%" columnDefs={cols} rowData={rows} getRowId={({ data }) => data.tradeId}
                rowSelection="multiple" rowDragManaged statusBar defaultColDef={{ sortable: true, resizable: true, filter: true }}
                onGridReady={(e) => e.api.setNodesSelected({ nodes: [e.api.getDisplayedRowAtIndex(1)!], newValue: true })} ariaLabel="Theme preview grid" />
            </div>
            <div style={{ ...cssVarStyle(tokens), marginTop: 12, padding: 12, borderRadius: tokens.radius, background: tokens.rowBg, color: tokens.fg, fontFamily: tokens.font }} data-testid="studio-chart">
              <ChartToolbar value={chartType} onChange={setChartType} types={['column', 'bar', 'line', 'donut', 'radar']} />
              <ChartView options={{ type: chartType, data: chartData, categoryKey: 'desk', series: [{ key: 'pnl', name: 'P&L' }, { key: 'risk', name: 'Risk' }], height: 220 }} />
            </div>
          </Panel>

          <div className="cols-2">
            <Panel title={issues.length ? `Contrast: ${issues.length} to fix` : 'Contrast: all pairs pass AA'} id="contrast">
              <ul className="contrast">
                {pairs.map(([name, fg, bg, need]) => {
                  const r = contrastRatio(fg, bg);
                  return <li key={name}><span>{name}</span><span className={r >= need ? 'pass' : 'fail'}>{r ? r.toFixed(2) : '?'}:1 {r >= need ? 'Pass' : 'Fail'}</span></li>;
                })}
              </ul>
              {issues.length > 0 && (
                <Btn style={{ marginTop: 10 }} onClick={() => setTokens((t) => ({ ...t, fg: readableOn(t.rowBg), headerFg: readableOn(t.headerBg), accentFg: readableOn(t.accent), muted: contrastRatio(t.muted, t.bg) < 4.5 ? readableOn(t.bg) : t.muted }))}>
                  Fix text colours
                </Btn>
              )}
            </Panel>
            <Panel title="CSS variables" id="css" actions={<Btn className="btn-sm" onClick={() => { void copyText(css).then(setCopied); }}>{copied ? 'Copied' : 'Copy CSS'}</Btn>}>
              <textarea className="control code" readOnly value={css} aria-label="Theme CSS" />
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}

function cssVarStyle(t: ThemeTokens): Record<string, string> {
  return themeToCssVars(t);
}
