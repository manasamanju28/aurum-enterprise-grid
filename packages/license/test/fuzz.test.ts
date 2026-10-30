/** Forged, mutated and malformed licence keys must never verify or throw. */
import { describe, it, expect } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { verifyLicenseSignature, parseLicenseKey } from '../src/index';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pub = Buffer.from(publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)).toString('base64url');
const issue = (p: Record<string, unknown>) => {
  const body = 'AGRID1.' + Buffer.from(JSON.stringify(p)).toString('base64url');
  return body + '.' + sign(null, Buffer.from(body), privateKey).toString('base64url');
};
const good = issue({ v: 1, product: 'aurum-grid-enterprise', licensee: 'Acme', issued: '2026-10-01', expires: '2027-10-01', id: 'k1' });

describe('fuzz: licence keys', () => {
  it('the genuine key verifies', async () => {
    expect(await verifyLicenseSignature(good, pub)).not.toBeNull();
  });

  it('1,000 single-character mutations of a genuine key are all rejected', async () => {
    const r = rng(51);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.=+/ ';
    let rejected = 0;
    for (let i = 0; i < 1000; i++) {
      const pos = Math.floor(r() * good.length);
      const ch = alphabet[Math.floor(r() * alphabet.length)];
      if (ch === good[pos]) continue;
      const bad = good.slice(0, pos) + ch + good.slice(pos + 1);
      const res = await verifyLicenseSignature(bad, pub);
      // base64url padding bits can make a different character decode to the same bytes; that is not a forgery
      if (res) expect(Buffer.from(bad.split('.')[1] ?? '', 'base64url').equals(Buffer.from(good.split('.')[1], 'base64url')) && Buffer.from(bad.split('.')[2] ?? '', 'base64url').equals(Buffer.from(good.split('.')[2], 'base64url'))).toBe(true);
      else rejected++;
    }
    expect(rejected).toBeGreaterThan(900);
  });

  it('random strings and hostile payloads never verify or throw', async () => {
    const r = rng(52);
    const samples = ['', '.', '..', 'AGRID1..', 'AGRID1.e30.', 'AGRID1.%%%.%%%', 'AGRID1.' + 'A'.repeat(100_000) + '.AA', `AGRID1.${Buffer.from('{"__proto__":{"v":1}}').toString('base64url')}.AA`];
    for (let i = 0; i < 500; i++) samples.push(Array.from({ length: Math.floor(r() * 80) }, () => String.fromCharCode(32 + Math.floor(r() * 95))).join(''));
    for (const s of samples) {
      expect(() => parseLicenseKey(s)).not.toThrow();
      await expect(verifyLicenseSignature(s, pub)).resolves.toBeNull();
    }
  });

  it('a key signed by someone else, or with an edited expiry, is rejected', async () => {
    const other = generateKeyPairSync('ed25519').privateKey;
    const body = 'AGRID1.' + Buffer.from(JSON.stringify({ v: 1, product: 'aurum-grid-enterprise', licensee: 'X', issued: '2026-01-01', expires: '2099-01-01', id: 'x' })).toString('base64url');
    expect(await verifyLicenseSignature(body + '.' + sign(null, Buffer.from(body), other).toString('base64url'), pub)).toBeNull();
    const [, , sig] = good.split('.');
    expect(await verifyLicenseSignature(`${body}.${sig}`, pub)).toBeNull();
  });
});
