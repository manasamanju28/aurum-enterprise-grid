import React, { useEffect, useId, useMemo, useRef, useState, type ReactNode, type SelectHTMLAttributes, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';
import { AurumGrid, type AurumGridRef } from '@aurum-grid/react';
import { createChart, createChartStudio, createSparkline, CHART_TYPES, type Chart, type ChartOptions, type ChartType, type ChartStudio, type StudioTool } from '@aurum-grid/charts';
import { downloadBlob } from '@aurum-grid/core';
import type { Grid, GridOptions, GridState } from '@aurum-grid/core';
import { readPref, writePref } from './prefs';
import { useTheme } from './theme';
import { createUsageTracker } from '@aurum-grid/enterprise';
import { track } from './analytics';

/* ---------------- layout ---------------- */

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1>{title}</h1>
        {children && <p className="lede">{children}</p>}
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </header>
  );
}

export function Panel({ title, description, count, actions, children, className = '', id, flush }: {
  title?: ReactNode; description?: ReactNode; count?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string; flush?: boolean;
}) {
  return (
    <section className={`panel ${flush ? 'flush' : ''} ${className}`} aria-labelledby={title && id ? `${id}-t` : undefined} id={id}>
      {(title || actions) && (
        <div className="panel-head">
          <div className="panel-head-text">
            {title && <h2 id={id ? `${id}-t` : undefined}>{title}{count != null && <span className="count">{count}</span>}</h2>}
            {description && <p className="panel-desc">{description}</p>}
          </div>
          {actions && <div className="toolbar">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A labelled band that groups several panels ("KEY METRICS ────"). */
export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="section-title">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}

/* ---------------- icons (inline SVG, currentColor) ---------------- */

const ICON_PATHS: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  filter: 'M3 5h18l-7 8v6l-4-2v-4z',
  download: 'M12 3v12m0 0-5-5m5 5 5-5M4 19h16',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  sparkle: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  x: 'M6 6l12 12M18 6 6 18',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  check: 'M5 12l5 5 9-10',
  live: 'M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3',
  mask: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 4l16 16',
  diff: 'M8 3v18M16 3v18M4 8h8M12 16h8',
  note: 'M5 4h14v12l-4 4H5zM15 20v-4h4',
  play: 'M8 5v14l11-7z',
};
export function Icon({ name, className = 'ico' }: { name: keyof typeof ICON_PATHS | string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.more} />
    </svg>
  );
}

/* ---------------- menus & tabs ---------------- */

export type MenuEntry =
  | { kind?: 'item'; label: string; onSelect: () => void; checked?: boolean; hint?: string; icon?: string; testId?: string; disabled?: boolean }
  | { kind: 'sep' }
  | { kind: 'head'; label: string };

/** Button that opens a small menu. Escape / outside click close it; focus returns to the button. */
export function Menu({ label, icon, entries, align = 'right', variant = 'default', testId, ariaLabel }: {
  label: ReactNode; icon?: string; entries: MenuEntry[]; align?: 'left' | 'right'; variant?: 'default' | 'primary' | 'ghost'; testId?: string; ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    (wrap.current?.querySelector('[role="menuitem"], [role="menuitemcheckbox"]') as HTMLElement | null)?.focus();
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };
  return (
    <div className="menu-wrap" ref={wrap}>
      <button ref={btn} type="button" className={`btn btn-${variant}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel} onClick={() => setOpen((o) => !o)} data-testid={testId}>
        {icon && <Icon name={icon} />}{label}<span aria-hidden="true" style={{ opacity: 0.6, fontSize: 10 }}>▾</span>
      </button>
      {open && (
        <div className="menu-pop" role="menu" id={menuId} data-align={align} onKeyDown={onMenuKey}>
          {entries.map((e, i) => {
            if (e.kind === 'sep') return <div key={i} className="menu-sep" role="separator" />;
            if (e.kind === 'head') return <div key={i} className="menu-head">{e.label}</div>;
            const checkable = e.checked !== undefined;
            return (
              <button key={i} type="button" className="menu-item" role={checkable ? 'menuitemcheckbox' : 'menuitem'} aria-checked={checkable ? e.checked : undefined}
                disabled={e.disabled} data-testid={e.testId} onClick={() => { setOpen(false); e.onSelect(); }}>
                {checkable ? <span className="check" aria-hidden="true">{e.checked ? '✓' : ''}</span> : e.icon ? <Icon name={e.icon} /> : <span className="check" />}
                <span>{e.label}</span>
                {e.hint && <span className="sub">{e.hint}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange, label }: { tabs: Array<{ id: K; label: string; count?: number }>; value: K; onChange: (k: K) => void; label: string }) {
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    onChange(n.id);
    requestAnimationFrame(() => document.getElementById(`tab-${n.id}`)?.focus());
  };
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button key={t.id} id={`tab-${t.id}`} type="button" role="tab" className="tab" aria-selected={t.id === value} aria-controls={`panel-${t.id}`}
          tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)} onKeyDown={(e) => onKey(e, i)}>
          {t.label}{t.count != null && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------------- controls ---------------- */

/** Inline label + control: "Theme: [select]". */
export function Field({ label, children, className = '' }: { label: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <span className={`field ${className}`}>
      <label htmlFor={id} className="field-label">{label}</label>
      {children(id)}
    </span>
  );
}

export function Select({ label, options, ...rest }: { label: string; options: Array<{ value: string; label: string }> } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} className="control" {...rest}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

/** Stacked label above a control — keeps rows of controls aligned. */
export function Ctl({ label, children, className = '' }: { label: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <span className={`ctl ${className}`}>
      <label htmlFor={id} className="ctl-label">{label}</label>
      {children(id)}
    </span>
  );
}

/** Search input with a leading magnifier icon. */
export function SearchField({ label, width = 260, ...rest }: { label: string; width?: number | string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <span className="field-icon" style={{ width }}>
      <Icon name="search" />
      <input type="search" className="control" aria-label={label} autoComplete="off" {...rest} />
    </span>
  );
}

export function TextInput({ label, ...rest }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <Field label={label}>{(id) => <input id={id} className="control" {...rest} />}</Field>;
}

export function Btn({ variant = 'default', className = '', ...rest }: { variant?: 'default' | 'primary' | 'ghost' | 'danger' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`btn btn-${variant} ${className}`} {...rest} />;
}

export function Toggle({ pressed, onChange, children, ...rest }: { pressed: boolean; onChange: (v: boolean) => void; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'>) {
  return (
    <button type="button" className={`btn btn-toggle ${pressed ? 'is-on' : ''}`} aria-pressed={pressed} onClick={() => onChange(!pressed)} {...rest}>
      {children}
    </button>
  );
}

export function StatusPill({ tone, children }: { tone: 'ok' | 'warn' | 'off' | 'error'; children: ReactNode }) {
  return <span className={`pill pill-${tone}`} role="status"><span className="pill-dot" aria-hidden="true" />{children}</span>;
}

/* ---------------- grid & chart wrappers ---------------- */

/** Grid events after which the visible layout may have changed. */
const LAYOUT_EVENTS = ['sortChanged', 'filterChanged', 'columnResized', 'columnMoved', 'columnVisible', 'columnPinned', 'columnRowGroupChanged', 'paginationChanged', 'rowGroupOpened', 'displayedColumnsChanged'] as const;

interface StoredLayout { columns: string; state: Partial<GridState> }

/**
 * Every grid on the site remembers its layout for this visitor: sorting, filters, column widths,
 * order, visibility, pinning, grouping, expanded groups and page. Selection and the search box
 * are deliberately not restored. A layout saved for a different set of columns is ignored.
 * Turn off per grid with persistLayout={false}; "Reset demo settings" in the footer clears all.
 */
export function GridView<T>({ height = 520, onReady, persistLayout = true, ...options }: GridOptions<T> & { height?: number | string; onReady?: (api: Grid<T>) => void; persistLayout?: boolean }) {
  const { tokens } = useTheme();
  const ref = useRef<AurumGridRef<T>>(null);
  const readyCalled = useRef(false);
  const layoutKey = persistLayout && (options.gridKey ?? options.ariaLabel) ? `grid-layout.${options.gridKey ?? options.ariaLabel}` : null;
  const columnsSig = (options.columnDefs ?? []).map((c) => ('field' in c && c.field) || ('colId' in c && c.colId) || ('headerName' in c && c.headerName) || '').join('|');
  const [initialState] = useState(() => {
    if (!layoutKey) return options.initialState;
    const saved = readPref<StoredLayout | null>(layoutKey, null);
    return saved && saved.columns === columnsSig ? { ...options.initialState, ...saved.state } : options.initialState;
  });
  useEffect(() => {
    if (ref.current?.api && !readyCalled.current) {
      readyCalled.current = true;
      const api = ref.current.api;
      // privacy-first usage analytics: feature names and column ids only, never values
      createUsageTracker(api, { name: options.ariaLabel ?? options.gridKey ?? 'grid', onEvent: (e) => track(`grid.${e.type}`, { grid: e.grid, ...(e.columns?.length ? { columns: e.columns.slice(0, 5).join(',') } : {}) }) });
      onReady?.(api);
    }
  });
  useEffect(() => {
    const api = ref.current?.api;
    if (!api || !layoutKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { columnState, filterModel, expandedGroupIds, pagination } = api.getState();
        writePref(layoutKey, { columns: columnsSig, state: { columnState, filterModel, expandedGroupIds, pagination } } satisfies StoredLayout);
      }, 400);
    };
    const offs = LAYOUT_EVENTS.map((t) => api.addEventListener(t as never, save));
    return () => {
      clearTimeout(timer);
      offs.forEach((off) => off());
    };
  }, [layoutKey, columnsSig]);
  // every grid on the website can be filtered from its headers' funnel icons, unless a page turns it off
  const defaultColDef = useMemo(() => ({ filter: true, ...options.defaultColDef }), [options.defaultColDef]);
  return <AurumGrid<T> ref={ref} {...options} defaultColDef={defaultColDef} initialState={initialState} theme={tokens} height={height} />;
}

/** A chart with the full studio toolbar (Chart: type, Customize, Show data, SVG, PNG, Explain, Trend, Forecast, Highlights, Best fit). */
export function ChartStudioView({ options, types, tools, fileName, className = '', forecastPeriods, onChange }: { options: ChartOptions; types?: ChartType[]; tools?: StudioTool[]; fileName?: string; className?: string; forecastPeriods?: number; onChange?: (o: ChartOptions) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const studio = useRef<ChartStudio | null>(null);
  const { tokens } = useTheme();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    studio.current = createChartStudio(host.current!, {
      chart: options, types, tools, fileName, forecastPeriods,
      download: (name, blob) => downloadBlob(name, blob),
      onChange: (o) => onChangeRef.current?.(o),
    });
    return () => {
      studio.current?.destroy();
      studio.current = null;
    };
  }, []);
  // data/series/handlers from the parent; user-chosen type/overlays live in the studio
  useEffect(() => {
    const { data, series, categoryKey, onPointClick, selectedCategory, valueFormat, emptyText } = options;
    studio.current?.update({ data, series, categoryKey, onPointClick, selectedCategory, valueFormat, emptyText });
  }, [options, tokens]);
  return <div ref={host} className={`chart-studio-host ${className}`} data-agr-theme={tokens.name} />;
}

export function ChartView({ options, className = '' }: { options: ChartOptions; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const { tokens } = useTheme();
  useEffect(() => {
    chart.current = createChart(host.current!, options);
    return () => {
      chart.current?.destroy();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    chart.current?.update(options);
  }, [options, tokens]);
  return <div ref={host} className={`chart-host ${className}`} data-agr-theme={tokens.name} />;
}

/** Chart toolbar: "Chart: [type]" with related actions in one aligned, wrapping group. */
export function ChartToolbar({ value, onChange, types, children }: { value: ChartType; onChange: (t: ChartType) => void; types?: ChartType[]; children?: ReactNode }) {
  const id = useId();
  return (
    <div className="agc-toolbar chart-toolbar" role="toolbar" aria-label="Chart controls">
      <div className="agc-toolbar-group">
        <span className="agc-field">
          <label htmlFor={id} className="agc-field-label">Chart:</label>
          <select id={id} className="agc-control" value={value} onChange={(e) => onChange(e.target.value as ChartType)}>
            {CHART_TYPES.filter((t) => !types || types.includes(t.value)).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </span>
      </div>
      {children && <div className="agc-toolbar-group">{children}</div>}
    </div>
  );
}

/** Small trend line (no axes) for KPI tiles. */
export function Spark({ values, width = 120, height = 34, label }: { values: number[]; width?: number; height?: number; label?: string }) {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const svg = createSparkline(values, { width, height, area: true });
    if (label) svg.setAttribute('aria-label', `${label}: ${svg.getAttribute('aria-label') ?? ''}`);
    host.current?.replaceChildren(svg);
  }, [values, width, height, label]);
  return <span ref={host} className="kpi-spark" />;
}

export function Kpi({ label, value, delta, tone, bare, spark }: { label: string; value: string; delta?: { label: string; direction: 'up' | 'down' | 'flat' } | null; tone?: 'good' | 'bad'; bare?: boolean; spark?: number[] }) {
  return (
    <div className={`kpi ${bare ? 'kpi-bare' : ''} ${spark ? 'kpi-has-spark' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-main">
        <div className="kpi-value">{value}</div>
        {delta && <div className={`kpi-delta kpi-${delta.direction} ${tone ? `kpi-${tone}` : ''}`}>{delta.label} <span className="sr">vs previous period</span></div>}
      </div>
      {spark && spark.length > 1 && <Spark values={spark} label={label} />}
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><p>{children}</p>{action}</div>;
}
