import { useEffect, useId, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useAi } from './ai-context';
import { copyText, useToast } from './toast';

export function Modal({ open, title, onClose, children, actions, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      try {
        d.showModal();
      } catch {
        d.setAttribute('open', '');
      }
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} aria-labelledby={`${id}-t`} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="modal-card">
        <div className="modal-head">
          <h2 id={`${id}-t`}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </dialog>
  );
}

function buildPrompt(page: string, md: string, max = 6000): string {
  return `I'm exploring the "${page}" page of Aurum Grid, an enterprise JavaScript data grid (pivoting, charts, dashboards and AI tools). Here is the page content in Markdown:\n\n${md.slice(0, max)}\n\nHelp me understand what it shows and how I'd build this with the Aurum Grid API.`;
}

interface Item {
  key: string;
  label: string;
  hint: string;
  icon: string;
  checked?: boolean;
  href?: string;
  run?: () => void;
  role?: 'menuitemradio' | 'menuitem';
}

/** "✦ AI Options" menu in the top navigation. */
export function AiOptionsMenu({ pageName }: { pageName: string }) {
  const ai = useAi();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [mdOpen, setMdOpen] = useState(false);
  const [gwOpen, setGwOpen] = useState(false);
  const [md, setMd] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    // Escape closes the menu wherever focus is (Safari does not focus a button on click, so focus may be on the page)
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onEsc);
    // move focus into the menu straight away (the menu is already in the DOM when this effect runs)
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"], [role^="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };
  const markdown = () => `# ${pageName}\n\n${ai.getPageMarkdown()}`;
  const prompt = () => buildPrompt(pageName, markdown());
  const linkPrompt = () => buildPrompt(pageName, markdown(), 1400);

  const items: Array<Item | 'sep' | { group: string }> = !open ? [] : [
    { group: 'AI provider' },
    { key: 'local', role: 'menuitemradio', icon: '◉', label: 'Local rules', hint: 'Private deterministic grid commands. Nothing leaves this browser.', checked: ai.activeId === 'local', run: () => { ai.setActive('local'); toast('Using local rules. Nothing is sent anywhere.'); } },
    ...ai.gateways.map<Item>((g) => ({
      key: g.id, role: 'menuitemradio', icon: '◎', label: g.name, checked: ai.activeId === g.id,
      hint: `Secure gateway · ${new URL(g.endpoint).host} · aggregates${g.shareSamples ? ' + redacted samples' : ' only'}`,
      run: () => { ai.setActive(g.id); toast(`Using ${g.name}. Only aggregates are sent; raw rows stay here.`); },
    })),
    { key: 'add', icon: '＋', label: 'Add secure gateway…', hint: 'Your server holds the model keys', run: () => setGwOpen(true) },
    'sep',
    { key: 'claude', icon: '✳', label: 'Open in Claude', hint: 'Ask questions about this grid demo', href: `https://claude.ai/new?q=${encodeURIComponent(linkPrompt())}` },
    { key: 'chatgpt', icon: '◌', label: 'Open in ChatGPT', hint: 'Ask questions about this grid demo', href: `https://chatgpt.com/?q=${encodeURIComponent(linkPrompt())}` },
    'sep',
    { key: 'copymd', icon: '⧉', label: 'Copy Markdown', hint: 'Copy this page content in Markdown', run: async () => { const ok = await copyText(markdown()); if (ok) toast('Copied this page as Markdown.', 'success'); else { setMd(markdown()); setMdOpen(true); toast('Copy was blocked — select the text and press Ctrl+C.', 'error'); } } },
    { key: 'viewmd', icon: '▤', label: 'View as Markdown', hint: 'Open this page in Markdown format', run: () => { setMd(markdown()); setMdOpen(true); } },
    { key: 'prompt', icon: '✎', label: 'Copy Prompt', hint: 'Ask questions in your AI tool', run: async () => { const ok = await copyText(prompt()); if (ok) toast('Copied a ready-to-paste prompt.', 'success'); else { setMd(prompt()); setMdOpen(true); } } },
  ];

  const onMenuKey = (e: ReactKeyboardEvent) => {
    const els = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      els[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      els[els.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') close(false);
  };

  return (
    <div className="ai-options">
      <button ref={btn} type="button" className="btn ai-options-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`}
        onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } }}>
        <span aria-hidden="true" className="spark">✦</span> AI Options <span aria-hidden="true" className="caret">▾</span>
      </button>
      {open && (
        <div ref={menu} id={`${id}-menu`} className="menu-card ai-menu" role="menu" aria-label="AI options" onKeyDown={onMenuKey}>
          {items.map((it, i) => {
            if (it === 'sep') return <div key={`s${i}`} className="menu-sep" role="separator" />;
            if ('group' in it) return <div key={it.group} className="menu-group-label" role="presentation">{it.group}</div>;
            const body = (
              <>
                <span className="menu-ico" aria-hidden="true">{it.icon}</span>
                <span className="menu-text"><span className="menu-label">{it.label}</span><span className="menu-hint">{it.hint}</span></span>
                <span className="menu-check" aria-hidden="true">{it.checked ? '✓' : ''}</span>
              </>
            );
            if (it.href) {
              return <a key={it.key} className="menu-row" role="menuitem" tabIndex={-1} href={it.href} target="_blank" rel="noopener noreferrer" onClick={() => close(false)}>{body}</a>;
            }
            return (
              <button key={it.key} type="button" className="menu-row" role={it.role ?? 'menuitem'} aria-checked={it.role === 'menuitemradio' ? !!it.checked : undefined} tabIndex={-1}
                onClick={() => { close(false); void it.run?.(); }}>
                {body}
              </button>
            );
          })}
          <div className="menu-foot">Active: {ai.activeLabel}</div>
        </div>
      )}
      <Modal open={mdOpen} title={`${pageName} — Markdown`} onClose={() => setMdOpen(false)} wide
        actions={<>
          <button type="button" className="btn" onClick={async () => toast((await copyText(md)) ? 'Copied.' : 'Copy was blocked — select the text and press Ctrl+C.', 'success')}>Copy</button>
          <button type="button" className="btn btn-primary" onClick={() => setMdOpen(false)}>Close</button>
        </>}>
        <textarea className="control code md-view" readOnly value={md} aria-label="Page as Markdown" onFocus={(e) => e.currentTarget.select()} />
      </Modal>
      <GatewayDialog open={gwOpen} onClose={() => setGwOpen(false)} />
    </div>
  );
}

function GatewayDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ai = useAi();
  const toast = useToast();
  const [name, setName] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [samples, setSamples] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const res = ai.addGateway({ name, endpoint, shareSamples: samples });
    if (!res.ok) return setError(res.error);
    setError(null);
    setName('');
    setEndpoint('');
    toast('Gateway added and selected.', 'success');
    onClose();
  };
  return (
    <Modal open={open} title="Add a secure AI gateway" onClose={onClose}
      actions={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={submit}>Add gateway</button></>}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p className="hint" style={{ margin: 0 }}>
          A gateway is your own server endpoint. It receives the question plus an aggregate summary (field names, totals, category counts),
          calls the model with keys kept on the server, and returns <code>{'{ "answer": "…" }'}</code>. Raw grid rows are never sent.
        </p>
        <label className="field-stack"><span className="field-label">Name</span><input className="control" value={name} onChange={(e) => setName(e.target.value)} placeholder="Desk AI gateway" maxLength={40} /></label>
        <label className="field-stack"><span className="field-label">Endpoint (https)</span><input className="control" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://ai.example.com/aurum-grid/ask" inputMode="url" required aria-invalid={!!error} /></label>
        <label className="check"><input type="checkbox" checked={samples} onChange={(e) => setSamples(e.target.checked)} /> Also share up to 3 redacted sample values per text field (e.g. "S••••s (16)")</label>
        {error && <p className="notice" role="alert">{error}</p>}
        {ai.gateways.length > 0 && (
          <div>
            <p className="field-label">Configured gateways</p>
            <ul className="plain-list">
              {ai.gateways.map((g) => (
                <li key={g.id}><span>{g.name} — {new URL(g.endpoint).host}</span> <button type="button" className="btn btn-sm btn-ghost" onClick={() => ai.removeGateway(g.id)}>Remove</button></li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </Modal>
  );
}
