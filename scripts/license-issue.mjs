// Usage: node scripts/license-issue.mjs "Acme Ltd" [years=1] [seats=1]
import { createPrivateKey, sign, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
const [licensee, yearsArg = '1', seatsArg = '1'] = process.argv.slice(2);
if (!licensee) { console.error('Usage: license-issue.mjs "<Licensee name>" [years] [seats]'); process.exit(1); }
const key = createPrivateKey(readFileSync('keys/license-signing.private.pem'));
const issued = new Date();
const expires = new Date(issued); expires.setUTCFullYear(expires.getUTCFullYear() + Number(yearsArg));
const payload = { v: 1, product: 'aurum-grid-enterprise', licensee, issued: issued.toISOString().slice(0, 10),
  expires: expires.toISOString().slice(0, 10), seats: Number(seatsArg), id: randomUUID() };
const body = 'AGRID1.' + Buffer.from(JSON.stringify(payload)).toString('base64url');
const sig = sign(null, Buffer.from(body), key).toString('base64url');
console.log(body + '.' + sig);
