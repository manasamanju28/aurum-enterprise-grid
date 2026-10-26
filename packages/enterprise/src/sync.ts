/**
 * Persist a grid configuration to a REST collection:
 *   POST {endpoint}            → 201 + Location: /grids/42   (or JSON { id })
 *   PUT  {resource}            ← debounced edits, strictly one at a time, latest wins
 * Without an endpoint the client stays in "local-only" mode and says so.
 */

export type SyncStatus = 'local-only' | 'idle' | 'creating' | 'saving' | 'saved' | 'error';

export interface SyncState {
  status: SyncStatus;
  message: string;
  resourceUrl: string | null;
  /** Number of edits made locally. */
  revision: number;
  /** Highest revision the server has confirmed. */
  savedRevision: number;
  lastSavedAt: string | null;
  requests: number;
}

type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export interface GridSyncOptions {
  endpoint?: string | null;
  fetch?: FetchLike;
  debounceMs?: number;
  headers?: Record<string, string>;
  timeoutMs?: number;
  onState?: (s: SyncState) => void;
}

export function validateCollectionUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const value = raw.trim();
  if (!value) return { ok: false, error: 'Enter an endpoint URL.' };
  let url: URL;
  try {
    url = new URL(value, typeof location !== 'undefined' ? location.href : 'http://localhost/');
  } catch {
    return { ok: false, error: 'That is not a valid URL.' };
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password) return { ok: false, error: 'Remove the user name and password from the URL.' };
  if (url.protocol === 'http:' && !local) return { ok: false, error: 'Use https:// — plain http is only allowed for localhost.' };
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, error: 'The endpoint must be an https:// URL.' };
  return { ok: true, url: url.toString() };
}

export class GridSync<P extends object = object> {
  private state: SyncState;
  private chain: Promise<void> = Promise.resolve();
  private pending: P | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private endpoint: string | null;
  private fetcher: FetchLike | null;

  constructor(private o: GridSyncOptions = {}) {
    this.fetcher = o.fetch ?? (typeof fetch === 'function' ? (fetch.bind(globalThis) as unknown as FetchLike) : null);
    if (o.endpoint) {
      const v = validateCollectionUrl(o.endpoint);
      if (!v.ok) throw new Error(v.error);
      this.endpoint = v.url;
    } else this.endpoint = null;
    this.state = {
      status: this.endpoint ? 'idle' : 'local-only',
      message: this.endpoint ? 'Ready to save to the server.' : 'Remote saving is off. Edits stay in this browser tab and have not been sent anywhere.',
      resourceUrl: null, revision: 0, savedRevision: 0, lastSavedAt: null, requests: 0,
    };
  }

  getState(): SyncState {
    return { ...this.state };
  }

  private set(patch: Partial<SyncState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.o.onState?.(this.getState());
  }

  private async request(method: 'POST' | 'PUT', url: string, body: P): Promise<{ status: number; location: string | null; json: unknown }> {
    if (!this.fetcher) throw new Error('fetch is not available in this environment');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.o.timeoutMs ?? 20_000);
    this.state.requests++;
    try {
      const res = await this.fetcher(url, {
        method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...this.o.headers },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const detail = json && typeof json === 'object' && 'error' in json ? `: ${String((json as { error: unknown }).error).slice(0, 200)}` : '';
        throw new Error(`HTTP ${res.status}${detail}`);
      }
      return { status: res.status, location: res.headers.get('Location') ?? res.headers.get('location'), json };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new Error('The server took too long to respond.');
      throw err;
    } finally {
      clearTimeout(t);
    }
  }

  /** POST the full configuration. Resolves once the server has created the resource (or failed). */
  create(payload: P): Promise<void> {
    if (!this.endpoint) {
      this.set({ status: 'local-only' });
      return Promise.resolve();
    }
    const endpoint = this.endpoint;
    this.chain = this.chain.then(async () => {
      this.set({ status: 'creating', message: 'Creating the grid on the server…' });
      try {
        const res = await this.request('POST', endpoint, payload);
        const id = res.json && typeof res.json === 'object' ? ((res.json as Record<string, unknown>).id ?? (res.json as Record<string, unknown>).gridId) : undefined;
        let resourceUrl: string | null = null;
        if (res.location) resourceUrl = new URL(res.location, endpoint).toString();
        else if (id != null && /^[\w.-]{1,128}$/.test(String(id))) resourceUrl = `${endpoint.replace(/\/+$/, '')}/${encodeURIComponent(String(id))}`;
        if (!resourceUrl) {
          this.set({ status: 'error', message: "The server created the grid but returned no Location header or id, so edits can't be saved. They are kept locally." });
          return;
        }
        this.set({ status: 'saved', resourceUrl, savedRevision: this.state.revision, lastSavedAt: new Date().toISOString(), message: `Created on the server (${res.status}).` });
      } catch (err) {
        this.set({ status: 'error', message: `Couldn't create the grid on the server: ${(err as Error).message}. Your data is kept locally.` });
      }
    });
    return this.chain;
  }

  /** Record an edit; the latest payload is PUT after the debounce interval. */
  update(payload: P): void {
    if (this.disposed) return;
    this.state.revision++;
    this.pending = payload;
    if (!this.endpoint) {
      this.set({ status: 'local-only', message: `Saved locally only (${this.state.revision} edit${this.state.revision === 1 ? '' : 's'}). Remote persistence has not occurred.` });
      return;
    }
    if (!this.state.resourceUrl) {
      this.set({ message: 'Edit kept. It will be sent once the grid exists on the server.' });
      if (this.state.status === 'error') return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.set({ status: 'saving', message: 'Unsaved changes…' });
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.o.debounceMs ?? 800);
  }

  /** Send any pending edit now (still serialised behind in-flight requests). */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.chain = this.chain.then(async () => {
      const body = this.pending;
      const url = this.state.resourceUrl;
      if (!body || !url || this.disposed) return;
      this.pending = null;
      const revision = this.state.revision;
      this.set({ status: 'saving', message: 'Saving…' });
      try {
        await this.request('PUT', url, body);
        this.set({
          status: this.pending ? 'saving' : 'saved',
          savedRevision: revision,
          lastSavedAt: new Date().toISOString(),
          message: this.pending ? 'Saving newer changes…' : `All changes saved (revision ${revision}).`,
        });
      } catch (err) {
        // keep the payload so a retry sends it, unless something newer arrived
        if (!this.pending) this.pending = body;
        this.set({ status: 'error', message: `Save failed: ${(err as Error).message}. Your edits are kept locally — retry or keep editing.` });
      }
    });
    return this.chain;
  }

  retry(): Promise<void> {
    return this.state.resourceUrl ? this.flush() : Promise.resolve();
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.disposed = true;
  }
}

export function createGridSync<P extends object>(o: GridSyncOptions = {}): GridSync<P> {
  return new GridSync<P>(o);
}

/* ------------------------------------------------------------------ *
 * In-browser mock REST collection, for demos and tests.
 * ------------------------------------------------------------------ */

export interface MockServerLogEntry {
  at: string;
  method: string;
  url: string;
  status: number;
  bytes: number;
}

export function createMockCollectionServer(o: { baseUrl?: string; latencyMs?: number | (() => number); failNext?: number } = {}) {
  const base = (o.baseUrl ?? 'https://mock.aurum-grid.local/api/grids').replace(/\/+$/, '');
  const store = new Map<string, unknown>();
  const log: MockServerLogEntry[] = [];
  let seq = 0;
  let failNext = o.failNext ?? 0;
  const latency = () => (typeof o.latencyMs === 'function' ? o.latencyMs() : o.latencyMs ?? 250);
  const respond = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n: string) => headers[n] ?? headers[n.toLowerCase()] ?? null },
    json: async () => body,
  });
  const fetchImpl: FetchLike = async (url, init = {}) => {
    await new Promise((r) => setTimeout(r, latency()));
    if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    const method = (init.method ?? 'GET').toUpperCase();
    const bytes = init.body?.length ?? 0;
    const done = (status: number, body: unknown, headers?: Record<string, string>) => {
      log.push({ at: new Date().toISOString(), method, url, status, bytes });
      return respond(status, body, headers);
    };
    if (failNext > 0) {
      failNext--;
      return done(503, { error: 'Service temporarily unavailable' });
    }
    if (bytes > 20 * 1024 * 1024) return done(413, { error: 'Payload too large' });
    const path = url.replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (method === 'POST' && path === base) {
      const id = `g${++seq}`;
      store.set(id, JSON.parse(init.body ?? '{}'));
      return done(201, { id }, { Location: `${base}/${id}` });
    }
    const m = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null;
    if (m && store.has(m)) {
      if (method === 'PUT') {
        store.set(m, JSON.parse(init.body ?? '{}'));
        return done(200, { id: m, saved: true });
      }
      if (method === 'GET') return done(200, store.get(m));
    }
    return done(404, { error: 'Not found' });
  };
  return {
    baseUrl: base,
    fetch: fetchImpl,
    log,
    get: (id: string) => store.get(id),
    failNextRequests: (n: number) => {
      failNext = n;
    },
  };
}
