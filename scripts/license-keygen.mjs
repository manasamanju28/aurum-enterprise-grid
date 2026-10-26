// Generates a NEW Ed25519 signing key pair for issuing Aurum Grid licenses.
// The private key is written to keys/ (git-ignored). Back it up somewhere safe —
// if you lose it you cannot issue renewals; if it leaks anyone can mint keys.
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
const force = process.argv.includes('--force');
if (existsSync('keys/license-signing.private.pem') && !force) {
  console.error('keys/license-signing.private.pem already exists. Use --force to replace (old keys will stop verifying).');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
mkdirSync('keys', { recursive: true });
writeFileSync('keys/license-signing.private.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
const b64 = Buffer.from(raw).toString('base64url');
writeFileSync('packages/license/src/public-key.ts',
  `// Public half of the Aurum Grid license signing key. Safe to publish.\nexport const PUBLIC_KEY_B64 = '${b64}';\n`);
console.log('New key pair created. Public key embedded in packages/license/src/public-key.ts');
