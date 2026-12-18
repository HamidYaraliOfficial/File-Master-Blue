// Creates a NEW private release key for this app only (JKS, RSA 4096, 35 years). Never reuse another app's key.
// Usage: node scripts/make-keystore.mjs [output-dir]   (default: ../Keystore next to Source/)
import { existsSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { root, run } from './lib.mjs';

const dir = resolve(process.argv[2] || join(root, '..', 'Keystore'));
const file = join(dir, 'file-master-blue-release.jks');
if (existsSync(file)) { console.error('A keystore already exists at', file, '- refusing to overwrite it (losing it means you can never update the app).'); process.exit(1); }
mkdirSync(dir, { recursive: true });
const alias = 'fmb-release';
const pass = randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
const dname = 'CN=Hamid Yarali, OU=File Master Blue, O=Hamid Yarali';
run('keytool', ['-genkeypair', '-storetype', 'JKS', '-keystore', file, '-alias', alias, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '12775',
  '-dname', dname, '-storepass', pass, '-keypass', pass]);
writeFileSync(join(dir, 'keystore.properties'), `storeFile=file-master-blue-release.jks\nstorePassword=${pass}\nkeyAlias=${alias}\nkeyPassword=${pass}\n`);
writeFileSync(join(dir, 'KEYSTORE_INFO.txt'), `*** CONFIDENTIAL - DO NOT SHARE, DO NOT UPLOAD TO GITHUB ***
File Master Blue release key
File      : file-master-blue-release.jks
Alias     : ${alias}
Password  : ${pass}   (store and key password are the same)
Owner     : ${dname}
Algorithm : RSA 4096, SHA384withRSA, valid ~35 years
Created   : ${new Date().toISOString()}

WARNING: every future update of the app MUST be signed with this same key.
If you lose this file or the password you can never update the app on Cafe Bazaar / Myket / Google Play.
Keep at least two offline backups. This key belongs to File Master Blue only; do not use it for other apps.
`);
try { chmodSync(file, 0o600); chmodSync(join(dir, 'keystore.properties'), 0o600); } catch (e) { /* windows */ }
console.log('Keystore created in', dir, '\nPassword is stored only in KEYSTORE_INFO.txt and keystore.properties.');
