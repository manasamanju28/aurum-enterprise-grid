/**
 * Localisation. Every built-in string goes through translate(): gridOptions.getLocaleText wins, then
 * gridOptions.localeText[key], then the English default. "{0}", "{1}"… are replaced by the variables.
 * The keys and English defaults are listed in LOCALE_EN (generated from the source; a test keeps it in sync).
 */
export interface LocaleOptions {
  localeText?: Record<string, string>;
  getLocaleText?: (params: { key: string; defaultValue: string; variableValues?: string[] }) => string;
}

export function translate(opts: LocaleOptions, key: string, defaultValue: string, vars?: Array<string | number>): string {
  const values = vars?.map((v) => (typeof v === 'number' ? v.toLocaleString() : String(v)));
  let out: string | undefined;
  const local = opts.localeText?.[key];
  if (opts.getLocaleText) {
    try {
      out = opts.getLocaleText({ key, defaultValue: local ?? defaultValue, variableValues: values });
    } catch (err) {
      console.error('Aurum Grid: getLocaleText threw', err);
    }
  }
  if (out == null || out === '') out = local ?? defaultValue;
  if (values?.length) out = out.replace(/\{(\d+)\}/g, (m, i) => values[Number(i)] ?? m);
  return out;
}
