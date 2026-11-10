/**
 * Per-visitor preferences, kept in this browser only (localStorage).
 * Every key starts with PREFIX so "Reset demo settings" can clear them all at once.
 * Reads and writes never throw: in private windows storage can be blocked, and the site
 * then simply starts fresh each visit.
 */
export const PREFIX = 'aurum-demo.';

export function readPref<T>(key: string, fallback: T, valid?: (v: unknown) => v is T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    const v = JSON.parse(raw) as unknown;
    return valid ? (valid(v) ? v : fallback) : (v as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown): void {
  try {
    if (value === undefined || value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage blocked or full: keep working without persistence */
  }
}

/** Clears every preference this site stored (theme, grid layouts, dismissed tips, saved reports…). */
export function resetAllPrefs(): number {
  let n = 0;
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(PREFIX) || k.startsWith('aurum-grid-demo.')) {
        localStorage.removeItem(k);
        n++;
      }
    }
  } catch {
    /* storage blocked */
  }
  return n;
}
