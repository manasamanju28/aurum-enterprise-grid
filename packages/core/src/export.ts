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

export async function writeClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // Clipboard may be blocked (permissions / insecure context). Callers still get the text back.
  }
}

/** Parse tab-separated clipboard text into a 2D array. */
export function parseTsv(text: string): string[][] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => line.split('\t'));
}
