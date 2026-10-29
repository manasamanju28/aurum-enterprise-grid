import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { downloadText, type Grid } from '@aurum-grid/core';
import {
  inspectFile, buildImportedGrid, withRows, ImportError, IMPORT_LIMITS, createGridSync, createMockCollectionServer, validateCollectionUrl,
  type InspectedFile, type ImportedGrid, type GridSync, type SyncState, type GridPayload,
} from '@aurum-grid/enterprise';
import { Btn, GridView, Select, Field, StatusPill, Panel } from './components';
import { CodeBlock } from './playground';
import { copyText, useToast } from './toast';

type Target = 'local' | 'mock' | 'custom';

const SAMPLE_CSV = `Trade ID,Desk,Trader,Notional (USD),Trade date,Confirmed,Notes
T-1001,FX,D. Rossi,"1,250,000",2026-03-01,yes,
T-1002,Rates,A. Schmidt,980000,2026-03-02,no,Awaiting docs
T-1003,Credit,B. Okafor,455000.50,2026-03-04,yes,
T-1004,FX,G. Chen,"2,100,000",2026-03-05,yes,Large ticket
T-1005,Equities,I. Kowalski,310000,2026-03-06,no,
T-1006,Rates,J. Dubois,775000,2026-03-09,yes,`;

const STATUS_TONE: Record<SyncState['status'], 'ok' | 'warn' | 'off' | 'error'> = { 'local-only': 'off', idle: 'off', creating: 'warn', saving: 'warn', saved: 'ok', error: 'error' };

export function ImportStudio() {
  const toast = useToast();
  const [file, setFile] = useState<InspectedFile | null>(null);
  const [sheet, setSheet] = useState(0);
  const [headers, setHeaders] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [grid, setGrid] = useState<ImportedGrid | null>(null);
  const [payload, setPayload] = useState<GridPayload | null>(null);
  const [api, setApi] = useState<Grid | null>(null);
  const [target, setTarget] = useState<Target>('mock');
  const [customUrl, setCustomUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [sync, setSync] = useState<GridSync<GridPayload> | null>(null);
  const [syncState, setSyncState] = useState<SyncState | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [failNext, setFailNext] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const mock = useMemo(() => createMockCollectionServer({ latencyMs: () => 200 + Math.random() * 350 }), []);

  const load = async (blob: Blob & { name?: string }) => {
    setBusy(true);
    setError(null);
    try {
      const info = await inspectFile(blob);
      setFile(info);
      setSheet(0);
    } catch (e) {
      setFile(null);
      setGrid(null);
      setError(e instanceof ImportError ? e.message : `Couldn't read that file: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  // (Re)build the grid when the file, sheet or header option changes.
  useEffect(() => {
    if (!file) return;
    const s = file.sheets[sheet];
    if (!s) return;
    try {
      const header = headers ? s.header : s.header.map((_, i) => `Column ${i + 1}`);
      const rows = headers ? s.rows : [s.header, ...s.rows];
      const g = buildImportedGrid(header, rows as string[][], { fileName: file.fileName, fileType: file.fileType, sheet: file.fileType === 'xlsx' ? s.name : null, gridName: file.fileName.replace(/\.[^.]+$/, '') });
      setGrid(g);
      setPayload(g.payload);
      setError(null);
    } catch (e) {
      setGrid(null);
      setError(e instanceof ImportError ? e.message : (e as Error).message);
    }
  }, [file, sheet, headers]);

  // Sync client for the chosen target; a new grid POSTs once, edits PUT (debounced, serialized).
  useEffect(() => {
    if (!grid) return;
    let endpoint: string | null = null;
    if (target === 'mock') endpoint = mock.baseUrl;
    if (target === 'custom') {
      const v = validateCollectionUrl(customUrl);
      if (!v.ok) {
        setUrlError(customUrl.trim() ? v.error : null);
        setSync(null);
        setSyncState(null);
        return;
      }
      setUrlError(null);
      endpoint = v.url;
    }
    const s = createGridSync<GridPayload>({ endpoint, fetch: target === 'mock' ? mock.fetch : undefined, debounceMs: 600, onState: setSyncState });
    setSync(s);
    setSyncState(s.getState());
    if (endpoint) void s.create(grid.payload);
    return () => s.dispose();
  }, [grid, target, customUrl, mock]);

  useEffect(() => {
    if (target !== 'mock') return;
    const t = setInterval(() => setLog(mock.log.slice(-8).map((e) => `${e.at.slice(11, 19)}  ${e.method.padEnd(4)} ${e.url.replace(mock.baseUrl, '/api/grids')} → ${e.status} (${e.bytes.toLocaleString()} B)`)), 400);
    return () => clearInterval(t);
  }, [target, mock]);

  const onEdit = useCallback((g?: { getRowData(): unknown[] } | null) => {
    const grid = g ?? api;
    if (!grid || !payload) return;
    const next = withRows(payload, grid.getRowData() as Array<Record<string, unknown>>);
    setPayload(next);
    sync?.update(next);
  }, [api, payload, sync]);

  const json = useMemo(() => (payload ? JSON.stringify(payload, null, 2) : ''), [payload]);
  const jsonPreview = json.length > 12_000 ? `${json.slice(0, 12_000)}\n… (${(json.length / 1024).toFixed(0)} KB total — download for the full payload)` : json;

  return (
    <div className="stack">
      <Panel title="1 · Upload a CSV or Excel file" id="import-upload">
        <div className="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void load(f); }}>
          <p><strong>Drop a .csv or .xlsx file here</strong> or choose one. Up to {IMPORT_LIMITS.maxBytes / 1048576} MB, {IMPORT_LIMITS.maxRows.toLocaleString()} rows and {IMPORT_LIMITS.maxColumns} columns. Files are read in your browser.</p>
          <div className="toolbar">
            <input ref={inputRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr" id="import-file"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} data-testid="import-file" />
            <Btn variant="primary" onClick={() => inputRef.current?.click()} disabled={busy}>{busy ? 'Reading…' : 'Choose file'}</Btn>
            <Btn onClick={() => void load(Object.assign(new Blob([SAMPLE_CSV], { type: 'text/csv' }), { name: 'sample-trades.csv' }))}>Use sample CSV</Btn>
            {file && <span className="hint" style={{ margin: 0 }}>{file.fileName} · {file.fileType.toUpperCase()}{file.sheets.length > 1 ? ` · ${file.sheets.length} sheets` : ''}</span>}
          </div>
        </div>
        {error && <p className="notice" role="alert">{error}</p>}
        {file && (
          <div className="toolbar" style={{ marginTop: 12 }}>
            {file.sheets.length > 1 && (
              <Select label="Sheet:" value={String(sheet)} onChange={(e) => setSheet(Number(e.target.value))}
                options={file.sheets.map((s, i) => ({ value: String(i), label: `${s.name} (${s.rows.length.toLocaleString()} rows)` }))} data-testid="sheet-picker" />
            )}
            <label className="check"><input type="checkbox" checked={headers} onChange={(e) => setHeaders(e.target.checked)} /> First row contains headers</label>
          </div>
        )}
        {grid?.warnings.length ? <ul className="warn-list" aria-label="Import warnings">{grid.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
      </Panel>

      {grid && payload && (
        <>
          <Panel title={`2 · Generated grid · ${payload.rowCount.toLocaleString()} rows × ${payload.columnCount} columns`} id="import-grid" actions={
            <>
              <Btn onClick={() => api?.exportDataAsCsv({ fileName: `${payload.gridName}.csv` })}>Export CSV</Btn>
              <Btn onClick={() => api?.exportDataAsExcel({ fileName: `${payload.gridName}.xlsx`, sheetName: payload.gridName.slice(0, 31) })}>Export Excel</Btn>
            </>
          }>
            <div className="chip-row" aria-label="Inferred columns" style={{ marginBottom: 10 }}>
              {payload.columns.map((c) => <span key={c.field} className="chip chip-static" title={`Source header: "${c.sourceHeader}"`}><strong>{c.headerName}</strong>&nbsp;<code>{c.field}</code>&nbsp;<em>{c.type}</em></span>)}
            </div>
            <div className="grid-frame" style={{ height: 360 }}>
              <GridView key={`${payload.source.fileName}-${sheet}-${headers}`} height="100%" onReady={setApi} rowData={grid.rowData}
                columnDefs={grid.columnDefs.map((c) => ({ ...c, editable: true }))} defaultColDef={{ sortable: true, resizable: true, filter: true }}
                undoRedoCellEditing statusBar ariaLabel="Imported data" onCellValueChanged={(e) => onEdit(e.api as never)} />
            </div>
            <p className="hint">Every cell is editable. Numbers, dates and yes/no values were inferred; headers became safe, unique field names while keeping readable labels.</p>
          </Panel>

          <div className="cols-2">
            <Panel title="3 · Backend payload" id="import-json" actions={
              <>
                <Btn onClick={async () => toast((await copyText(json)) ? 'Payload copied.' : 'Copy was blocked — download it instead.', 'success')}>Copy JSON</Btn>
                <Btn onClick={() => downloadText(`${payload.gridName}.grid.json`, json, 'application/json')}>Download JSON</Btn>
              </>
            }>
              <p className="hint" style={{ marginTop: 0 }}>Schema version {payload.schemaVersion} · {payload.source.fileName}{payload.source.sheet ? ` › ${payload.source.sheet}` : ''} · uploaded {new Date(payload.source.uploadedAt).toLocaleString()}</p>
              <CodeBlock code={jsonPreview} label="Grid payload JSON" />
            </Panel>

            <Panel title="4 · Save to a backend" id="import-sync">
              <div className="toolbar">
                <Select label="Target:" value={target} onChange={(e) => setTarget(e.target.value as Target)} data-testid="sync-target"
                  options={[{ value: 'local', label: 'Local only (no endpoint)' }, { value: 'mock', label: 'Simulated REST server' }, { value: 'custom', label: 'My endpoint…' }]} />
                {syncState && <StatusPill tone={STATUS_TONE[syncState.status]}>{syncState.status === 'saved' ? `Saved · rev ${syncState.savedRevision}` : syncState.status}</StatusPill>}
              </div>
              {target === 'custom' && (
                <div className="toolbar" style={{ marginTop: 8 }}>
                  <Field label="Collection URL:">{(id) => <input id={id} className="control" style={{ width: 280 }} placeholder="https://api.example.com/grids" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} aria-invalid={!!urlError} />}</Field>
                </div>
              )}
              {urlError && <p className="notice" role="alert">{urlError}</p>}
              <p className={`ask-result ${syncState?.status === 'error' ? 'is-error' : ''}`} role="status" data-testid="sync-status">
                {syncState?.message ?? (target === 'custom' ? 'Enter an https:// collection URL (http is allowed for localhost).' : '')}
              </p>
              {syncState?.status === 'error' && <Btn onClick={() => void sync?.retry()}>Retry</Btn>}
              {target === 'mock' && (
                <>
                  <label className="check"><input type="checkbox" checked={failNext} onChange={(e) => { setFailNext(e.target.checked); if (e.target.checked) mock.failNextRequests(1); }} /> Make the next request fail (to see error handling)</label>
                  <pre className="playground-log" aria-label="Server requests" role="log">{log.length ? log.join('\n') : 'No requests yet.'}</pre>
                </>
              )}
              <p className="hint">Generating the grid sends one <code>POST</code>; the new resource comes from the <code>Location</code> header or the returned <code>id</code>. Edits send a debounced <code>PUT</code>, one request at a time, so the latest edit always wins.</p>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
