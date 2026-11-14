import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as core from '@aurum-grid/core';
import * as enterprise from '@aurum-grid/enterprise';
import * as charts from '@aurum-grid/charts';
import * as aiPkg from '@aurum-grid/ai';
import * as mcpPkg from '@aurum-grid/mcp';
import * as sampleData from './examples/data.js';
import { Btn } from './components';
import { copyText, useToast } from './toast';
import { useTheme } from './theme';
import { downloadText } from '@aurum-grid/core';

/** Modules an example may import. Anything else is reported as an error. */
const MODULES: Record<string, unknown> = {
  '@aurum-grid/core': core,
  '@aurum-grid/enterprise': enterprise,
  '@aurum-grid/charts': charts,
  '@aurum-grid/ai': aiPkg,
  '@aurum-grid/mcp': mcpPkg,
  'aurum-grid': { ...core, ...enterprise, ...charts },
  './data.js': sampleData,
};

export type ExampleFn = (el: HTMLElement, ctx: { theme: unknown; log: (msg: string) => void }) => (() => void) | void;

/**
 * Turn an ES-module example into a function: `import { a, b as c } from 'x'` becomes a lookup
 * in MODULES and `export default function` becomes the return value.
 */
export function compileExample(source: string): ExampleFn {
  const imports: string[] = [];
  let body = source.replace(/^\s*import\s+(?:\{([^}]*)\}|\*\s+as\s+(\w+))\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (_m, named: string | undefined, star: string | undefined, from: string) => {
    if (!(from in MODULES)) throw new Error(`Unknown import "${from}". Examples can import ${Object.keys(MODULES).join(', ')}.`);
    const ref = `__modules[${JSON.stringify(from)}]`;
    imports.push(star ? `const ${star} = ${ref};` : `const {${named!.replace(/\b(\w+)\s+as\s+(\w+)/g, '$1: $2')}} = ${ref};`);
    return '';
  });
  if (/^\s*import\s/m.test(body)) throw new Error('Only named imports (import { … } from "…") are supported in the playground.');
  if (!/export\s+default\s+function/.test(body)) throw new Error('The example must have `export default function example(container, { theme, log }) { … }`.');
  body = body.replace(/export\s+default\s+function/, 'return function');
  const factory = new Function('__modules', `"use strict";\n${imports.join('\n')}\n${body}`) as (m: Record<string, unknown>) => ExampleFn;
  return factory(MODULES);
}

/* ---------------- lightweight syntax highlighting (React nodes, no innerHTML) ---------------- */

const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|\b(import|from|export|default|function|return|const|let|var|new|if|else|for|of|in|true|false|null|undefined|typeof|await|async|void)\b|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$]*)(?=\s*\()/g;

export function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of code.matchAll(TOKEN)) {
    if (m.index! > last) out.push(code.slice(last, m.index));
    const cls = m[1] ? 'tk-com' : m[2] ? 'tk-str' : m[3] ? 'tk-kw' : m[4] ? 'tk-num' : 'tk-fn';
    out.push(<span key={k++} className={cls}>{m[0]}</span>);
    last = m.index! + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

export function CodeBlock({ code, label, plain = false }: { code: string; label?: string; /** prose such as a prompt: no highlighting, lines wrap */ plain?: boolean }) {
  const toast = useToast();
  return (
    <div className={`code-block${plain ? ' is-plain' : ''}`}>
      <button type="button" className="btn btn-sm code-copy" onClick={async () => toast((await copyText(code)) ? 'Copied.' : 'Copy was blocked — select the code and press Ctrl+C.', 'success')}>Copy</button>
      <pre aria-label={label} tabIndex={0}><code>{plain ? code : highlight(code)}</code></pre>
    </div>
  );
}

/**
 * Editable example: highlighted editor on the left, the running result on the right.
 * Run re-executes the edited code; Reset restores the original.
 */
export function Playground({ source, fileName, fallback }: { source: string; fileName: string; fallback?: ExampleFn }) {
  const { tokens } = useTheme();
  const toast = useToast();
  const [code, setCode] = useState(source);
  const [runSeq, setRunSeq] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const host = useRef<HTMLDivElement>(null);
  const pre = useRef<HTMLPreElement>(null);
  const dirty = code !== source;
  const lines = useMemo(() => code.split('\n').length, [code]);

  useEffect(() => setCode(source), [source]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.replaceChildren();
    const mount = document.createElement('div');
    mount.className = 'playground-mount';
    el.append(mount);
    setLogs([]);
    setError(null);
    let cleanup: (() => void) | void;
    const log = (msg: string) => setLogs((l) => [...l.slice(-30), String(msg)]);
    try {
      let fn: ExampleFn;
      try {
        fn = compileExample(code);
      } catch (e) {
        // A strict Content-Security-Policy can forbid compiling code; the unedited example still runs.
        if (!dirty && fallback && /unsafe-eval|Content Security|EvalError/i.test(String((e as Error).message) + (e as Error).name)) fn = fallback;
        else throw e;
      }
      cleanup = fn(mount, { theme: tokens, log });
    } catch (e) {
      const blocked = /unsafe-eval|Content Security|EvalError/i.test(String((e as Error).message) + (e as Error).name);
      setError(blocked
        ? 'This website\'s security policy doesn\'t allow running edited code in the browser. Copy the code into your project to run it — the unedited example above runs normally.'
        : `${(e as Error).name}: ${(e as Error).message}`);
    }
    return () => {
      try {
        cleanup?.();
      } catch {
        /* ignore */
      }
    };
  }, [runSeq, tokens, source]);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const t = e.currentTarget;
      const { selectionStart: s, selectionEnd: en } = t;
      const next = `${code.slice(0, s)}  ${code.slice(en)}`;
      setCode(next);
      requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      setRunSeq((n) => n + 1);
    }
  };

  return (
    <div className="playground">
      <div className="playground-bar" role="toolbar" aria-label="Code tools">
        <span className="playground-file">{fileName}{dirty ? ' · edited' : ''}</span>
        <Btn className="btn-sm" variant="primary" onClick={() => setRunSeq((n) => n + 1)} title="Ctrl+Enter">▶ Run</Btn>
        <Btn className="btn-sm" disabled={!dirty} onClick={() => { setCode(source); setRunSeq((n) => n + 1); }}>Reset</Btn>
        <Btn className="btn-sm" onClick={async () => toast((await copyText(code)) ? 'Code copied.' : 'Copy was blocked — select the code and press Ctrl+C.', 'success')}>Copy</Btn>
        <Btn className="btn-sm" onClick={() => downloadText(fileName, code, 'text/javascript')}>Download</Btn>
      </div>
      <div className="playground-split">
        <div className="editor" style={{ ['--lines' as string]: lines }}>
          <pre ref={pre} className="editor-highlight" aria-hidden="true"><code>{highlight(code)}{'\n'}</code></pre>
          <textarea className="editor-input" value={code} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={`${fileName} source (Tab indents, Ctrl+Enter runs)`}
            onChange={(e) => setCode(e.target.value)} onKeyDown={onKey}
            onScroll={(e) => { if (pre.current) { pre.current.scrollTop = e.currentTarget.scrollTop; pre.current.scrollLeft = e.currentTarget.scrollLeft; } }} />
        </div>
        <div className="playground-result">
          {error && <p className="notice" role="alert">{error}</p>}
          <div ref={host} className="playground-host" data-agr-theme={tokens.name} />
          {logs.length > 0 && (
            <pre className="playground-log" aria-label="Example output" role="log">{logs.join('\n')}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
