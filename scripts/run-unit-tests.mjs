// Compiles the pure-Java core + tests with the local JDK and runs them (no Android SDK needed).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'android/app/src/main/java/com/hamidyarali/filemasterblue');
const out = mkdtempSync(join(tmpdir(), 'fmb-unit-'));
try {
  execFileSync('javac', ['--release', '8', '-d', out,
    join(src, 'Hashing.java'), join(src, 'ZipGuard.java'), join(src, 'DHash.java'), join(src, 'VaultCrypto.java'),
    join(root, 'tests/unit/CoreTests.java')], { stdio: 'inherit' });
  execFileSync('java', ['-cp', out, 'com.hamidyarali.filemasterblue.CoreTests'], { stdio: 'inherit' });
} finally { rmSync(out, { recursive: true, force: true }); }
