import { setStyles } from './utils.js';

export function csvEscape(value: string, sep = ','): string {
  // Guard against CSV/formula injection when opened in spreadsheet apps.
  let v = value;
  if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = `'${v}`;
  if (v.includes('"') || v.includes(sep) || v.includes('\n') || v.includes('\r')) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function toCsv(rows: string[][], sep = ','): string {
  return rows.map((r) => r.map((c) => csvEscape(c, sep)).join(sep)).join('\r\n');
}

export function xmlEscape(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function xmlTagName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_.-]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`;
}

type DownloadHandler = (fileName: string, blob: Blob) => void | Promise<void>;
let downloadHandler: DownloadHandler | null = null;

/**
 * Replace how files are saved (e.g. to route through a host app, an Electron
 * dialog, or a sandboxed viewer's download API). Pass null to restore the default.
 */
export function setDownloadHandler(fn: DownloadHandler | null): void {
  downloadHandler = fn;
}

/** Strip path separators and control characters from a suggested file name. */
export function safeFileName(name: string, fallback = 'export'): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim().slice(0, 120);
  return cleaned || fallback;
}

export function downloadBlob(fileName: string, blob: Blob): void {
  const name = safeFileName(fileName);
  if (downloadHandler) {
    void downloadHandler(name, blob);
    return;
  }
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  fileName = name;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(fileName: string, text: string, mime = 'text/plain'): void {
  downloadBlob(fileName, new Blob([text], { type: `${mime};charset=utf-8` }));
}


/**
 * Tab-separated text for the clipboard, in the format Excel and Google Sheets use: a cell that
 * contains a tab, a line break or starts with a quote is wrapped in quotes, with quotes doubled.
 */
export function toTsv(rows: string[][], delimiter = '\t'): string {
  const needs = new RegExp(`[${delimiter === '\t' ? '\\t' : delimiter.replace(/[\\\]^-]/g, '\\$&')}\\r\\n]|^"`);
  const cell = (v: string) => (needs.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(cell).join(delimiter)).join('\n');
}

/**
 * Parse tab-separated clipboard text (from Excel, Sheets, Numbers or a grid) into a 2D array.
 * Quoted cells may contain tabs and line breaks. One trailing line break is ignored.
 */
export function parseTsv(text: string, delimiter = '\t'): string[][] {
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  const n = src.length;
  for (;;) {
    let value = '';
    if (src[i] === '"') {
      // a quoted cell only counts as quoted if the closing quote ends the cell
      let j = i + 1;
      let buf = '';
      let closed = false;
      while (j < n) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') { buf += '"'; j += 2; continue; }
          closed = j + 1 >= n || src[j + 1] === delimiter || src[j + 1] === '\n';
          break;
        }
        buf += src[j++];
      }
      if (closed) {
        value = buf;
        i = j + 1;
      }
    }
    if (i < n && src[i] !== delimiter && src[i] !== '\n' && !value) {
      let j = i;
      while (j < n && src[j] !== delimiter && src[j] !== '\n') j++;
      value = src.slice(i, j);
      i = j;
    }
    row.push(value);
    if (i >= n) break;
    if (src[i] === '\n') {
      rows.push(row);
      row = [];
    }
    i++;
  }
  rows.push(row);
  return rows;
}

/** Copy text: the async Clipboard API, falling back to a hidden textarea where it is unavailable (plain http, older browsers). */
export async function writeClipboard(text: string, suppressApi = false): Promise<boolean> {
  try {
    if (!suppressApi && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // blocked by permissions or focus; try the fallback below
  }
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  setStyles(ta, 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;');
  const active = document.activeElement as HTMLElement | null;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  active?.focus?.({ preventScroll: true });
  return ok;
}
