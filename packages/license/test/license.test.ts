import { describe, it, expect, beforeEach } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { verifyLicenseSignature, parseLicenseKey, trialDaysLeft, LicenseManager, needsWatermark, TRIAL_DAYS } from '../src/index';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pubB64 = Buffer.from(publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)).toString('base64url');

function issue(payload: Record<string, unknown>, key = privateKey): string {
  const body = 'AGRID1.' + Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + sign(null, Buffer.from(body), key).toString('base64url');
}

const base = { v: 1, product: 'aurum-grid-enterprise', licensee: 'Acme Ltd', issued: '2026-10-24', expires: '2027-10-24', id: 'x' };

describe('license keys', () => {
  it('verifies a correctly signed key', async () => {
    const p = await verifyLicenseSignature(issue(base), pubB64);
    expect(p?.licensee).toBe('Acme Ltd');
  });
  it('rejects tampered payloads and foreign signatures', async () => {
    const key = issue(base);
    const [h, , s] = key.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...base, expires: '2099-01-01' })).toString('base64url')}.${s}`;
    expect(await verifyLicenseSignature(forged, pubB64)).toBeNull();
    const other = generateKeyPairSync('ed25519').privateKey;
    expect(await verifyLicenseSignature(issue(base, other), pubB64)).toBeNull();
    expect(parseLicenseKey('garbage')).toBeNull();
  });
});

describe('trial', () => {
  beforeEach(() => localStorage.clear());
  it('counts down 30 days', () => {
    const start = Date.UTC(2026, 0, 1);
    expect(trialDaysLeft(start, start)).toBe(TRIAL_DAYS);
    expect(trialDaysLeft(start, start + 29.5 * 86_400_000)).toBe(1);
    expect(trialDaysLeft(start, start + 31 * 86_400_000)).toBe(0);
  });
  it('manager reports trial then trial-expired with watermark', async () => {
    let now = Date.UTC(2026, 0, 1);
    LicenseManager.setClock(() => now);
    let s = await LicenseManager.setLicenseKey(null);
    expect(s.state).toBe('trial');
    expect(needsWatermark(s)).toBe(false);
    now += 31 * 86_400_000;
    s = await LicenseManager.evaluate();
    expect(s.state).toBe('trial-expired');
    expect(needsWatermark(s)).toBe(true);
  });
  it('flags an invalid key', async () => {
    const s = await LicenseManager.setLicenseKey('AGRID1.e30.AAAA');
    expect(s.state).toBe('invalid');
  });
});
