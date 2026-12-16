import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PageHeader } from '../components';
import { CodeBlock } from '../playground';
import { FrameworkTabs } from '../frameworks';
import { DOC_PAGES, DOC_SECTIONS, findDoc, type DocBlock, type DocPage, type ReferenceTable } from '../docs-content';
import reference from '../generated/api-reference.json';

interface RefMember { name: string; type?: string; doc: string; package?: string; callback?: string }
const REF = reference as unknown as Record<ReferenceTable, RefMember[]>;

/** `code`, **bold** and [text](href) inside a line of doc text. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let k = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] != null) out.push(<code key={k++}>{m[1]}</code>);
    else if (m[2] != null) out.push(<strong key={k++}>{m[2]}</strong>);
    else out.push(<a key={k++} href={m[4]} {...(/^https?:/.test(m[4]) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{inline(m[3])}</a>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function readSlug(): string | null {
  return new URLSearchParams(location.hash.split('?')[1] ?? '').get('p');
}

/** Enterprise if it lives in an Enterprise package, or its description says it needs Enterprise. */
function isEnterprise(m: RefMember): boolean {
  return (m.package != null && m.package !== 'core') || /^Enterprise\b|needs the \w+Module|\(Enterprise\)/.test(m.doc);
}

function ReferenceTableView({ table }: { table: ReferenceTable }) {
  const rows = REF[table] ?? [];
  const [q, setQ] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (!onlyFree || !isEnterprise(r)) && (!s || r.name.toLowerCase().includes(s) || r.doc.toLowerCase().includes(s) || (r.callback ?? '').toLowerCase().includes(s)));
  }, [rows, q, onlyFree]);
  const isEvents = table === 'events';
  return (
    <div className="doc-ref stack-sm">
      <div className="doc-ref-tools">
        <input className="control" type="search" placeholder={`Filter ${rows.length} entries…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter the reference" data-testid="doc-ref-filter" />
        {!isEvents && (
          <label className="doc-check"><input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> Community only</label>
        )}
        <span className="hint" aria-live="polite">{shown.length} shown</span>
      </div>
      <div className="doc-table-wrap">
        <table className="doc-table" data-testid="doc-ref-table">
          <thead>
            <tr>{isEvents ? <><th>Event</th><th>Callback option</th></> : <><th>Name and type</th><th>Description</th></>}</tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.name} id={`ref-${r.name}`}>
                {isEvents ? (
                  <>
                    <td><code>{r.name}</code></td>
                    <td><code>{r.callback}</code>{r.doc && <div className="doc-ref-doc">{r.doc}</div>}</td>
                  </>
                ) : (
                  <>
                    <td className="doc-ref-name">
                      <code>{r.name}</code>{isEnterprise(r) && <span className="edition-badge is-small" title="Needs @aurum-grid/enterprise (free, MIT)">Ent</span>}
                      <div className="doc-ref-type">{r.type}</div>
                    </td>
                    <td className="doc-ref-doc">{r.doc ? inline(r.doc) : <span className="muted">—</span>}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isEvents && <p className="hint">Listen with the callback option (<code>onCellClicked</code>), with <code>grid.addEventListener('cellClicked', fn)</code>, or with your framework's event binding.</p>}
    </div>
  );
}

function Block({ b }: { b: DocBlock }) {
  switch (b.kind) {
    case 'p': return <p>{inline(b.text)}</p>;
    case 'h': return <h3 className="doc-h">{b.text}</h3>;
    case 'code': return <CodeBlock code={b.code} label={b.label ?? 'Code example'} />;
    case 'list': {
      const items = b.items.map((t, i) => <li key={i}>{inline(t)}</li>);
      return b.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    case 'table': return (
      <div className="doc-table-wrap">
        <table className="doc-table">
          <thead><tr>{b.head.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
    case 'note': return <div className={`doc-note is-${b.tone ?? 'info'}`} role="note">{inline(b.text)}</div>;
    case 'frameworks': return <FrameworkTabs />;
    case 'reference': return <ReferenceTableView table={b.table} />;
    case 'demo': return (
      <p className="doc-demo"><a className="btn" href={`#/features?f=${b.feature}`}>See it running</a> <a className="btn btn-ghost" href={`#/features?f=${b.feature}&tab=code`}>Open the editable code</a></p>
    );
  }
}

function DocNav({ current, query }: { current: DocPage; query: string }) {
  const q = query.trim().toLowerCase();
  const match = (d: DocPage) => !q || d.title.toLowerCase().includes(q) || d.summary.toLowerCase().includes(q);
  return (
    <nav className="doc-nav" aria-label="Documentation">
      {DOC_SECTIONS.map((s) => {
        const pages = DOC_PAGES.filter((d) => d.section === s && match(d));
        if (!pages.length) return null;
        return (
          <div key={s} className="doc-nav-group">
            <p className="feature-group-label">{s}</p>
            {pages.map((d) => (
              <a key={d.slug} href={`#/docs?p=${d.slug}`} aria-current={d.slug === current.slug ? 'page' : undefined}>
                {d.title}{d.edition === 'enterprise' && <span className="edition-badge is-small" title="Needs @aurum-grid/enterprise (free, MIT)"><span aria-hidden="true">Ent</span><span className="vh"> (Enterprise)</span></span>}
              </a>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

export default function DocsPage() {
  const [slug, setSlug] = useState(readSlug);
  const [query, setQuery] = useState('');
  const page = findDoc(slug);
  useEffect(() => {
    const on = () => setSlug(readSlug());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const first = useRef(true);
  useEffect(() => {
    document.title = `${page.title} · Docs · Aurum Grid`;
    // moving between pages starts at the top of the article; the first visit keeps the page header in view
    if (first.current) first.current = false;
    else document.querySelector('.doc-article')?.scrollIntoView?.({ block: 'start' });
  }, [page]);
  const i = DOC_PAGES.indexOf(page);
  const prev = DOC_PAGES[i - 1];
  const next = DOC_PAGES[i + 1];
  return (
    <div className="stack">
      <PageHeader title="Documentation">Everything you need to add Aurum Grid to your app: setup for each framework, a step-by-step guide for every feature, and the full API reference.</PageHeader>
      <div className="doc-layout">
        <aside className={`doc-side${query.trim() ? ' is-searching' : ''}`}>
          <input className="control doc-search" type="search" placeholder={`Search ${DOC_PAGES.length} pages…`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the documentation" data-testid="doc-search" />
          <label className="doc-jump">
            <span className="vh">Go to page</span>
            <select className="control" value={page.slug} onChange={(e) => { location.hash = `#/docs?p=${e.target.value}`; }} data-testid="doc-jump">
              {DOC_SECTIONS.map((s) => (
                <optgroup key={s} label={s}>
                  {DOC_PAGES.filter((d) => d.section === s).map((d) => <option key={d.slug} value={d.slug}>{d.title}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <DocNav current={page} query={query} />
        </aside>
        <article className="doc-article" data-testid="doc-article" aria-labelledby="doc-title">
          <p className="doc-crumb">{page.section}</p>
          <h2 id="doc-title" className="doc-title">{page.title}</h2>
          <p className="doc-summary">
            {page.edition && <span className={`edition-badge ${page.edition === 'community' ? 'is-free' : ''}`}>{page.edition === 'community' ? '@aurum-grid/core' : '@aurum-grid/enterprise'}</span>}
            {inline(page.summary)}
          </p>
          {page.editionNote && <p className="hint">{page.editionNote}</p>}
          {page.blocks.map((b, k) => <Fragment key={k}><Block b={b} /></Fragment>)}
          <nav className="doc-pager" aria-label="Previous and next page">
            {prev ? <a href={`#/docs?p=${prev.slug}`} rel="prev"><span className="hint">Previous</span>{prev.title}</a> : <span />}
            {next ? <a href={`#/docs?p=${next.slug}`} rel="next" className="is-next"><span className="hint">Next</span>{next.title}</a> : <span />}
          </nav>
        </article>
      </div>
    </div>
  );
}
