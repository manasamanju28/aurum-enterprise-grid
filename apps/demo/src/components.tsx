import { useEffect, useId, useRef, type ReactNode, type SelectHTMLAttributes, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';
import { AurumGrid, type AurumGridRef } from '@aurum-grid/react';
import { createChart, createChartStudio, createSparkline, CHART_TYPES, type Chart, type ChartOptions, type ChartType, type ChartStudio, type StudioTool } from '@aurum-grid/charts';
import { downloadBlob } from '@aurum-grid/core';
import type { Grid, GridOptions } from '@aurum-grid/core';
import { useTheme } from './theme';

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

export function Panel({ title, actions, children, className = '', id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`panel ${className}`} aria-labelledby={title && id ? `${id}-t` : undefined}>
      {(title || actions) && (
        <div className="panel-head">
          {title && <h2 id={id ? `${id}-t` : undefined}>{title}</h2>}
          {actions && <div className="toolbar">{actions}</div>}
        </div>
      )}
      {children}
    </section>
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

export function GridView<T>({ height = 520, onReady, ...options }: GridOptions<T> & { height?: number | string; onReady?: (api: Grid<T>) => void }) {
  const { tokens } = useTheme();
  const ref = useRef<AurumGridRef<T>>(null);
  const readyCalled = useRef(false);
  useEffect(() => {
    if (ref.current?.api && !readyCalled.current) {
      readyCalled.current = true;
      onReady?.(ref.current.api);
    }
  });
  return <AurumGrid<T> ref={ref} {...options} theme={tokens} height={height} />;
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
