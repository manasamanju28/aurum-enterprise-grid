/**
 * Aurum Grid licensing.
 *
 * Model: every install gets a 30-day evaluation trial. After that a signed
 * annual license key ($200 per developer per year) removes the watermark and console notices.
 *
 * Keys are `AGRID1.<base64url payload>.<base64url Ed25519 signature>`.
 * Only the holder of the private signing key (kept OUT of the repo) can mint
 * keys; the library ships just the public key, so keys cannot be forged.
 *
 * Like other commercial JS grids, an expired/missing license never breaks the
 * host application — it shows a watermark and a console notice instead.
 */
import { PUBLIC_KEY_B64 } from './public-key.js';

export const TRIAL_DAYS = 30;
const DAY = 86_400_000;
const TRIAL_STORAGE_KEY = 'aurum-grid.trial-start';

export interface LicensePayload {
  v: 1;
  product: 'aurum-grid-enterprise';
  licensee: string;
  /** ISO date (YYYY-MM-DD) */
  issued: string;
  /** ISO date (YYYY-MM-DD) — renewal date */
  expires: string;
  seats?: number;
  id: string;
}

export type LicenseState = 'valid' | 'trial' | 'trial-expired' | 'expired' | 'invalid' | 'checking';

export interface LicenseStatus {
  state: LicenseState;
  licensee?: string;
  expires?: string;
  daysLeft?: number;
  message: string;
}

type Listener = (status: LicenseStatus) => void;

export function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function parseLicenseKey(key: string): { payload: LicensePayload; body: string; sig: Uint8Array<ArrayBuffer> } | null {
  const parts = key.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'AGRID1') return null;
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(parts[1]));
    const payload = JSON.parse(json) as LicensePayload;
    if (payload.v !== 1 || payload.product !== 'aurum-grid-enterprise' || !payload.expires) return null;
    return { payload, body: `${parts[0]}.${parts[1]}`, sig: base64UrlToBytes(parts[2]) };
  } catch {
    return null;
  }
}

/** Verify signature with WebCrypto Ed25519. Resolves null if the signature is wrong or the browser can't check it. */
export async function verifyLicenseSignature(key: string, publicKeyB64 = PUBLIC_KEY_B64): Promise<LicensePayload | null> {
  const r = await checkLicenseSignature(key, publicKeyB64);
  return r.result === 'valid' ? r.payload : null;
}

/**
 * Like verifyLicenseSignature, but tells "wrong signature" apart from "this browser can't verify
 * Ed25519" (Chrome before 137, Safari before 17, plain-http pages without WebCrypto).
 */
export async function checkLicenseSignature(
  key: string,
  publicKeyB64 = PUBLIC_KEY_B64,
): Promise<{ result: 'valid'; payload: LicensePayload } | { result: 'unverifiable'; payload: LicensePayload } | { result: 'invalid' }> {
  const parsed = parseLicenseKey(key);
  if (!parsed) return { result: 'invalid' };
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { result: 'unverifiable', payload: parsed.payload };
  let pub: CryptoKey;
  try {
    pub = await subtle.importKey('raw', base64UrlToBytes(publicKeyB64), { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return { result: 'unverifiable', payload: parsed.payload };
  }
  try {
    const ok = await subtle.verify({ name: 'Ed25519' }, pub, parsed.sig, new TextEncoder().encode(parsed.body));
    return ok ? { result: 'valid', payload: parsed.payload } : { result: 'invalid' };
  } catch {
    return { result: 'invalid' };
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Day count left in an evaluation that started at `startMs`. */
export function trialDaysLeft(startMs: number, nowMs = Date.now()): number {
  return Math.max(0, TRIAL_DAYS - Math.floor((nowMs - startMs) / DAY));
}

class LicenseManagerImpl {
  private status: LicenseStatus = { state: 'checking', message: 'Checking license…' };
  private listeners = new Set<Listener>();
  private key: string | null = null;
  private now: () => number = () => Date.now();
  private pending: Promise<LicenseStatus> | null = null;

  /** Call once at app start-up, before creating grids. */
  setLicenseKey(key: string | null | undefined): Promise<LicenseStatus> {
    this.key = key?.trim() || null;
    return this.evaluate();
  }

  private purchaseUrl: string | null = null;

  /**
   * Where the evaluation watermark's "Buy a licence" link points (your checkout or pricing page).
   * Only absolute https:// URLs are accepted; anything else is ignored and returns false.
   */
  setPurchaseUrl(url: string | null | undefined): boolean {
    if (!url) {
      this.purchaseUrl = null;
      return true;
    }
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || u.username || u.password) return false;
      this.purchaseUrl = u.toString();
      for (const l of this.listeners) l(this.status);
      return true;
    } catch {
      return false;
    }
  }

  getPurchaseUrl(): string | null {
    return this.purchaseUrl;
  }

  /** Testing hook — override the clock. */
  setClock(now: () => number): void {
    this.now = now;
  }

  getStatus(): LicenseStatus {
    if (this.status.state === 'checking' && !this.pending) void this.evaluate();
    return this.status;
  }

  ready(): Promise<LicenseStatus> {
    return this.pending ?? this.evaluate();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private trialStart(): number {
    const store = safeStorage();
    let raw: string | null = null;
    try {
      raw = store?.getItem(TRIAL_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= this.now()) return parsed;
    const start = this.now();
    try {
      store?.setItem(TRIAL_STORAGE_KEY, String(start));
    } catch {
      // storage full or blocked (private browsing): the trial simply restarts next visit
    }
    return start;
  }

  private generation = 0;

  evaluate(): Promise<LicenseStatus> {
    const gen = ++this.generation;
    const run = async (): Promise<LicenseStatus> => {
      let next: LicenseStatus;
      if (this.key) {
        const check = await checkLicenseSignature(this.key);
        // a browser that can't check Ed25519 signatures must not punish a paying customer with a watermark
        const payload = check.result === 'invalid' ? null : check.payload;
        if (check.result === 'unverifiable' && typeof console !== 'undefined') {
          console.info('Aurum Grid: this browser cannot verify licence signatures (Ed25519); the key was accepted without verification.');
        }
        if (!payload) {
          next = { state: 'invalid', message: 'Aurum Grid: the license key is not valid. Showing evaluation watermark.' };
        } else {
          const expMs = Date.parse(payload.expires + 'T23:59:59Z');
          const daysLeft = Math.ceil((expMs - this.now()) / DAY);
          next =
            daysLeft > 0
              ? { state: 'valid', licensee: payload.licensee, expires: payload.expires, daysLeft, message: `Licensed to ${payload.licensee} until ${payload.expires}` }
              : { state: 'expired', licensee: payload.licensee, expires: payload.expires, daysLeft: 0, message: `Aurum Grid: the license for ${payload.licensee} expired on ${payload.expires}. Renew at $200 per developer per year.` };
        }
      } else {
        const left = trialDaysLeft(this.trialStart(), this.now());
        next =
          left > 0
            ? { state: 'trial', daysLeft: left, message: `Aurum Grid evaluation: ${left} day${left === 1 ? '' : 's'} left` }
            : { state: 'trial-expired', daysLeft: 0, message: 'Aurum Grid: the 30-day evaluation has ended. Buy a licence ($200 per developer per year) to remove the watermark.' };
      }
      // a newer setLicenseKey() call has started: its result wins
      if (gen !== this.generation) return this.pending ?? next;
      this.status = next;
      if (next.state !== 'valid' && next.state !== 'trial' && typeof console !== 'undefined') {
        console.warn(next.message);
      }
      for (const l of this.listeners) l(next);
      return next;
    };
    this.pending = run();
    return this.pending;
  }
}

export const LicenseManager = new LicenseManagerImpl();

/** Whether the grid should paint the evaluation watermark. */
export function needsWatermark(status: LicenseStatus): boolean {
  return status.state === 'trial-expired' || status.state === 'expired' || status.state === 'invalid';
}
