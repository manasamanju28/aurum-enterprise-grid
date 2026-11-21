// Pins the exact decisions in the licence module (found by mutation testing: these checks could be
// changed without any test failing before).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pubB64 = Buffer.from(publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)).toString('base64url');

// The manager verifies against the shipped public key; point it at this test's key.
vi.mock('../src/public-key.js', () => ({ PUBLIC_KEY_B64: pubB64 }));

const lic = await import('../src/index');
const { parseLicenseKey, checkLicenseSignature, verifyLicenseSignature, LicenseManager, needsWatermark, trialDaysLeft, base64UrlToBytes, bytesToBase64Url, TRIAL_DAYS } = lic;

const DAY = 86_400_000;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function issueRaw(prefix: string, payload: unknown, key = privateKey): string {
  const body = `${prefix}.${b64(payload)}`;
  return body + '.' + sign(null, Buffer.from(body), key).toString('base64url');
}
const base = { v: 1, product: 'aurum-grid-enterprise', licensee: 'Acme Ltd', issued: '2026-10-24', expires: '2027-10-24', id: 'x' };
const issue = (p: Record<string, unknown> = base) => issueRaw('AGRID1', p);

describe('base64url helpers', () => {
  it('round-trips every byte value and every padding length', () => {
    for (let n = 0; n < 7; n++) {
      const bytes = Uint8Array.from({ length: n * 37 + n }, (_, i) => (i * 97 + n) & 255);
      const s = bytesToBase64Url(bytes);
      expect(s).not.toMatch(/[+/=]/);
      expect(Array.from(base64UrlToBytes(s))).toEqual(Array.from(bytes));
    }
    expect(bytesToBase64Url(Uint8Array.from([251, 255, 191]))).toBe('-_-_');
    expect(Array.from(base64UrlToBytes('-_-_'))).toEqual([251, 255, 191]);
  });
});

describe('parseLicenseKey format checks', () => {
  it('accepts a well-formed key, trimming whitespace', () => {
    const p = parseLicenseKey(`  ${issue()}\n`);
    expect(p?.payload.licensee).toBe('Acme Ltd');
    expect(p?.body.startsWith('AGRID1.')).toBe(true);
    expect(p?.sig.length).toBe(64);
  });
  it('rejects the wrong prefix', () => {
    expect(parseLicenseKey(issueRaw('AGRID2', base))).toBeNull();
    expect(parseLicenseKey(issueRaw('agrid1', base))).toBeNull();
  });
  it('rejects the wrong number of parts', () => {
    const k = issue();
    expect(parseLicenseKey(k.split('.').slice(0, 2).join('.'))).toBeNull();
    expect(parseLicenseKey(k + '.extra')).toBeNull();
  });
  it('rejects the wrong version, product, or a missing expiry', () => {
    expect(parseLicenseKey(issue({ ...base, v: 2 }))).toBeNull();
    expect(parseLicenseKey(issue({ ...base, v: '1' }))).toBeNull();
    expect(parseLicenseKey(issue({ ...base, product: 'other' }))).toBeNull();
    expect(parseLicenseKey(issue({ ...base, expires: '' }))).toBeNull();
    const { expires: _e, ...noExp } = base;
    expect(parseLicenseKey(issue(noExp))).toBeNull();
  });
  it('rejects a payload that is not JSON', () => {
    expect(parseLicenseKey(`AGRID1.${Buffer.from('{oops').toString('base64url')}.AAAA`)).toBeNull();
  });
});

describe('checkLicenseSignature outcomes', () => {
  it('valid key → valid with payload; verify returns the payload', async () => {
    const r = await checkLicenseSignature(issue(), pubB64);
    expect(r).toEqual({ result: 'valid', payload: expect.objectContaining({ licensee: 'Acme Ltd' }) });
    expect((await verifyLicenseSignature(issue(), pubB64))?.id).toBe('x');
  });
  it('signed by someone else → invalid with no payload', async () => {
    const r = await checkLicenseSignature(issueRaw('AGRID1', base, generateKeyPairSync('ed25519').privateKey), pubB64);
    expect(r).toEqual({ result: 'invalid' });
  });
  it('malformed signature bytes → invalid (verify throws)', async () => {
    const [h, p] = issue().split('.');
    expect(await checkLicenseSignature(`${h}.${p}.AA`, pubB64)).toEqual({ result: 'invalid' });
  });
  it('no WebCrypto at all → unverifiable, keeping the payload', async () => {
    const orig = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    try {
      const r = await checkLicenseSignature(issue(), pubB64);
      expect(r.result).toBe('unverifiable');
      expect(r.result !== 'invalid' && r.payload.licensee).toBe('Acme Ltd');
      expect(await verifyLicenseSignature(issue(), pubB64)).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'crypto', orig);
    }
  });
});

describe('LicenseManager with a real signed key', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    localStorage.clear();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    info = vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    info.mockRestore();
    LicenseManager.setClock(() => Date.now());
  });

  it('valid until the end of the expiry day (UTC), then expired', async () => {
    const key = issue({ ...base, expires: '2027-01-10' });
    LicenseManager.setClock(() => Date.parse('2027-01-09T00:00:00Z'));
    let s = await LicenseManager.setLicenseKey(key);
    expect(s).toMatchObject({ state: 'valid', licensee: 'Acme Ltd', expires: '2027-01-10', daysLeft: 2 });
    expect(s.message).toBe('Licensed to Acme Ltd until 2027-01-10');
    expect(needsWatermark(s)).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    LicenseManager.setClock(() => Date.parse('2027-01-10T23:59:58Z'));
    s = await LicenseManager.evaluate();
    expect(s).toMatchObject({ state: 'valid', daysLeft: 1 });

    LicenseManager.setClock(() => Date.parse('2027-01-10T23:59:59Z'));
    s = await LicenseManager.evaluate();
    expect(s).toMatchObject({ state: 'expired', licensee: 'Acme Ltd', expires: '2027-01-10', daysLeft: 0 });
    expect(s.message).toContain('expired on 2027-01-10');
    expect(needsWatermark(s)).toBe(true);
    expect(warn).toHaveBeenCalledWith(s.message);
  });

  it('a forged key is invalid, warns once, and shows the watermark', async () => {
    const s = await LicenseManager.setLicenseKey(issueRaw('AGRID1', base, generateKeyPairSync('ed25519').privateKey));
    expect(s.state).toBe('invalid');
    expect(s.licensee).toBeUndefined();
    expect(needsWatermark(s)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('an unverifiable browser accepts the key with an info notice and no warning', async () => {
    const subtle = globalThis.crypto.subtle;
    const orig = subtle.importKey.bind(subtle);
    (subtle as any).importKey = () => Promise.reject(new Error('no ed25519'));
    try {
      LicenseManager.setClock(() => Date.parse('2027-01-01T00:00:00Z'));
      const s = await LicenseManager.setLicenseKey(issue());
      expect(s.state).toBe('valid');
      expect(info).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      (subtle as any).importKey = orig;
    }
  });

  it('an empty or whitespace key means trial, not invalid', async () => {
    expect((await LicenseManager.setLicenseKey('   ')).state).toBe('trial');
    expect((await LicenseManager.setLicenseKey('')).state).toBe('trial');
    expect(warn).not.toHaveBeenCalled();
  });

  it('notifies subscribers and stops after unsubscribe', async () => {
    const seen: string[] = [];
    const off = LicenseManager.subscribe((st) => seen.push(st.state));
    await LicenseManager.setLicenseKey(null);
    off();
    await LicenseManager.setLicenseKey('AGRID1.bad.x');
    expect(seen).toEqual(['trial']);
  });

  it('ready() returns the in-flight check', async () => {
    const p = LicenseManager.setLicenseKey(null);
    expect(LicenseManager.ready()).toBe(p);
    expect((await p).state).toBe('trial');
  });
});

describe('trial bookkeeping', () => {
  const KEY = 'aurum-grid.trial-start';
  beforeEach(() => localStorage.clear());
  afterEach(() => LicenseManager.setClock(() => Date.now()));

  it('message wording and day counts at the edges', async () => {
    const start = Date.UTC(2026, 0, 1);
    localStorage.setItem(KEY, String(start));
    LicenseManager.setClock(() => start);
    let s = await LicenseManager.setLicenseKey(null);
    expect(s).toMatchObject({ state: 'trial', daysLeft: TRIAL_DAYS, message: `Aurum Grid evaluation: ${TRIAL_DAYS} days left` });
    LicenseManager.setClock(() => start + 29 * DAY);
    s = await LicenseManager.evaluate();
    expect(s).toMatchObject({ state: 'trial', daysLeft: 1, message: 'Aurum Grid evaluation: 1 day left' });
    LicenseManager.setClock(() => start + 30 * DAY);
    s = await LicenseManager.evaluate();
    expect(s).toMatchObject({ state: 'trial-expired', daysLeft: 0 });
    expect(trialDaysLeft(start, start + 30 * DAY - 1)).toBe(1);
    expect(trialDaysLeft(start, start + 300 * DAY)).toBe(0);
  });

  it('keeps an existing valid start date', async () => {
    const start = Date.UTC(2026, 0, 1);
    localStorage.setItem(KEY, String(start));
    LicenseManager.setClock(() => start + 10 * DAY);
    const s = await LicenseManager.setLicenseKey(null);
    expect(s.daysLeft).toBe(20);
    expect(localStorage.getItem(KEY)).toBe(String(start));
  });

  it.each([['future', (n: number) => String(n + DAY)], ['zero', () => '0'], ['negative', () => '-5'], ['NaN', () => 'abc'], ['Infinity', () => 'Infinity']])(
    'resets a %s start date to now',
    async (_label, val) => {
      const now = Date.UTC(2026, 5, 1);
      localStorage.setItem(KEY, val(now));
      LicenseManager.setClock(() => now);
      const s = await LicenseManager.setLicenseKey(null);
      expect(s.daysLeft).toBe(TRIAL_DAYS);
      expect(localStorage.getItem(KEY)).toBe(String(now));
    },
  );

  it('a start date exactly equal to now is kept', async () => {
    const now = Date.UTC(2026, 5, 1);
    localStorage.setItem(KEY, String(now));
    LicenseManager.setClock(() => now);
    await LicenseManager.setLicenseKey(null);
    expect(localStorage.getItem(KEY)).toBe(String(now));
  });

  it('unreadable storage still gives a trial', async () => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new Error('blocked'); };
    try {
      expect((await LicenseManager.setLicenseKey(null)).state).toBe('trial');
    } finally {
      Storage.prototype.getItem = get;
    }
  });
});

describe('purchase URL', () => {
  afterEach(() => LicenseManager.setPurchaseUrl(null));
  it('accepts https only, without credentials, and normalises it', () => {
    expect(LicenseManager.setPurchaseUrl('https://a2labs.example/buy')).toBe(true);
    expect(LicenseManager.getPurchaseUrl()).toBe('https://a2labs.example/buy');
    expect(LicenseManager.setPurchaseUrl('https://A2LABS.example')).toBe(true);
    expect(LicenseManager.getPurchaseUrl()).toBe('https://a2labs.example/');
  });
  it.each(['http://a2labs.example/buy', 'javascript:alert(1)', 'data:text/html,x', 'https://user@a2labs.example/', 'https://:pw@a2labs.example/', '/relative', 'not a url'])(
    'rejects %s and keeps the previous URL',
    (bad) => {
      LicenseManager.setPurchaseUrl('https://good.example/');
      expect(LicenseManager.setPurchaseUrl(bad)).toBe(false);
      expect(LicenseManager.getPurchaseUrl()).toBe('https://good.example/');
    },
  );
  it('null or empty clears it', () => {
    LicenseManager.setPurchaseUrl('https://good.example/');
    expect(LicenseManager.setPurchaseUrl('')).toBe(true);
    expect(LicenseManager.getPurchaseUrl()).toBeNull();
  });
  it('tells subscribers so the watermark link refreshes', () => {
    const fn = vi.fn();
    const off = LicenseManager.subscribe(fn);
    LicenseManager.setPurchaseUrl('https://good.example/');
    off();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('needsWatermark', () => {
  it.each([['valid', false], ['trial', false], ['checking', false], ['trial-expired', true], ['expired', true], ['invalid', true]] as const)('%s → %s', (state, want) => {
    expect(needsWatermark({ state, message: '' })).toBe(want);
  });
});
