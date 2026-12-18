// Shared helpers for the offline build scripts.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, createWriteStream, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';

export const root = resolve(import.meta.dirname, '..');
export const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
export const APP_ID = 'com.hamidyarali.filemasterblue';
export const [MAJOR, MINOR, PATCH] = pkg.version.split('.').map(Number);
export const VERSION_CODE = MAJOR * 10000 + MINOR * 100 + PATCH;   // 1.2.3 -> 10203
export const MIN_SDK = 24, TARGET_SDK = 34;
export const TOOLS_DIR = process.env.FMB_TOOLS || join(root, '.tools');

// Pinned download (GitHub only). The SHA-256 value is checked after download.
export const PINNED = {
  'android-34.jar': { url: 'https://raw.githubusercontent.com/Reginer/aosp-android-jar/main/android-34/android.jar', sha256: 'd6b3248f33ca93606a4581fa7c678231dd6e3e69f3b7062c8da5ed2c49bdf396' }
};

export function sha256File(p) { return createHash('sha256').update(readFileSync(p)).digest('hex'); }

export async function ensureTool(name) {
  const p = join(TOOLS_DIR, name);
  const spec = PINNED[name];
  if (existsSync(p) && sha256File(p) === spec.sha256) return p;
  mkdirSync(TOOLS_DIR, { recursive: true });
  console.log('downloading', name, '(SHA-256 pinned) ...');
  const res = await fetch(spec.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`download failed ${res.status}: ${spec.url}`);
  writeFileSync(p, Buffer.from(await res.arrayBuffer()));
  const got = sha256File(p);
  if (got !== spec.sha256) throw new Error(`SHA-256 mismatch for ${name}: expected ${spec.sha256}, got ${got}`);
  return p;
}

export function which(cmd, extra = []) {
  for (const c of extra) if (c && existsSync(c)) return c;
  const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}
export function need(cmd, hint, extra) {
  const p = which(cmd, extra);
  if (!p) throw new Error(`Missing tool "${cmd}". ${hint}`);
  return p;
}
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} ... failed (${r.status})\n${r.stdout || ''}\n${r.stderr || ''}`);
  return (r.stdout || '') + (r.stderr || '');
}

/** Reads keystore settings from env vars or a keystore.properties file. Never falls back to a debug key. */
export function loadKeystore() {
  const env = process.env;
  if (env.FMB_KEYSTORE_FILE) return { file: env.FMB_KEYSTORE_FILE, storePass: env.FMB_KEYSTORE_PASSWORD, alias: env.FMB_KEY_ALIAS, keyPass: env.FMB_KEY_PASSWORD || env.FMB_KEYSTORE_PASSWORD };
  const candidates = [env.FMB_KEYSTORE_PROPERTIES, join(root, 'keystore.properties'), join(root, '..', 'Keystore', 'keystore.properties')].filter(Boolean);
  for (const f of candidates) {
    if (!existsSync(f)) continue;
    const p = {};
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((l) => { const m = /^\s*([A-Za-z.]+)\s*=\s*(.*)\s*$/.exec(l); if (m) p[m[1]] = m[2]; });
    const dir = resolve(f, '..');
    return { file: resolve(dir, p.storeFile), storePass: p.storePassword, alias: p.keyAlias, keyPass: p.keyPassword || p.storePassword };
  }
  throw new Error('No release keystore found. Run "npm run keystore" first (or set FMB_KEYSTORE_FILE / FMB_KEYSTORE_PASSWORD / FMB_KEY_ALIAS). Building with a debug key is refused on purpose: Cafe Bazaar rejects it.');
}
export function certFingerprint(ks) {
  const out = run('keytool', ['-list', '-v', '-keystore', ks.file, '-storepass', ks.storePass, '-alias', ks.alias]);
  const m = /SHA256:\s*([0-9A-F:]+)/i.exec(out);
  const owner = /Owner:\s*(.*)/.exec(out);
  if (!m) throw new Error('cannot read certificate fingerprint');
  if (/Android Debug/i.test(owner ? owner[1] : '')) throw new Error('This keystore holds the Android debug certificate. Refusing to sign.');
  return { sha256: m[1].replace(/:/g, '').toLowerCase(), owner: owner ? owner[1] : '' };
}
