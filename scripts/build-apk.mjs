// Offline release build WITHOUT Gradle/Maven/Google servers:
//   web bundle -> aapt (resources+assets) -> javac (Java 8) -> dx (dex) -> zipalign -> apksigner (v1+v2+v3) -> verify
// Needs: Node 18+, JDK 11+, and the Android build tools "aapt", "dx" (or d8) and the pinned android.jar (auto-downloaded).
// On Ubuntu/Debian: sudo apt-get install openjdk-21-jdk-headless aapt dalvik-exchange zipalign apksigner
import { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { root, pkg, APP_ID, VERSION_CODE, MIN_SDK, TARGET_SDK, ensureTool, need, run, loadKeystore, certFingerprint, sha256File } from './lib.mjs';

const app = join(root, 'android/app/src/main');
const work = join(root, 'build/offline');
const outDir = process.env.FMB_OUT || join(root, 'build/out');
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true }); mkdirSync(outDir, { recursive: true });

const javac = need('javac', 'Install a JDK (11+).');
const aapt = need('aapt', 'sudo apt-get install aapt  (or use Android build-tools).', [process.env.AAPT]);
const dx = need('dx', 'sudo apt-get install dalvik-exchange  (or Android build-tools "dx").', [process.env.DX, '/usr/lib/android-sdk/build-tools/debian/dx']);
const androidJar = process.env.ANDROID_JAR || await ensureTool('android-34.jar');
const zipalign = need('zipalign', 'sudo apt-get install zipalign  (or Android build-tools).');
const apksigner = need('apksigner', 'sudo apt-get install apksigner  (or Android build-tools).', [process.env.APKSIGNER, '/usr/bin/apksigner']);
const ks = loadKeystore();
const cert = certFingerprint(ks);
console.log('signing certificate owner:', cert.owner);

if (!existsSync(join(app, 'assets/www/app.js'))) run('node', [join(root, 'scripts/build-web.mjs')]);

// 1) manifest: inject package / version / sdk (the Gradle build gets these from build.gradle instead)
let mf = readFileSync(join(app, 'AndroidManifest.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
mf = mf.replace('<manifest ', `<manifest package="${APP_ID}" android:versionCode="${VERSION_CODE}" android:versionName="${pkg.version}" `)
  .replace('<application', `<uses-sdk android:minSdkVersion="${MIN_SDK}" android:targetSdkVersion="${TARGET_SDK}" />\n    <application`);
writeFileSync(join(work, 'AndroidManifest.xml'), mf);

// 2) resources + assets
const res = join(work, 'unsigned.apk');
run(aapt, ['package', '-f', '-M', join(work, 'AndroidManifest.xml'), '-S', join(app, 'res'), '-A', join(app, 'assets'), '-I', androidJar,
  '--min-sdk-version', String(MIN_SDK), '--target-sdk-version', String(TARGET_SDK), '--version-code', String(VERSION_CODE), '--version-name', pkg.version, '-F', res]);

// 3) java -> class -> dex
const classes = join(work, 'classes'); mkdirSync(classes);
const srcDir = join(app, 'java/com/hamidyarali/filemasterblue');
const srcs = readdirSync(srcDir).filter((f) => f.endsWith('.java')).map((f) => join(srcDir, f));
run(javac, ['--release', '8', '-Xlint:-options', '-encoding', 'UTF-8', '-cp', androidJar, '-d', classes, ...srcs]);
run(dx, ['--dex', `--min-sdk-version=${MIN_SDK}`, `--output=${join(work, 'classes.dex')}`, classes]);
run(aapt, ['add', 'unsigned.apk', 'classes.dex'], { cwd: work });

// 4) zipalign, then sign with v1 + v2 + v3 (apksigner omits v1 by default when minSdk >= 24, so it is forced on)
const aligned = join(work, 'aligned.apk');
run(zipalign, ['-f', '-p', '4', res, aligned]);
const final = join(outDir, `file-master-blue-${pkg.version}-release.apk`);
run(apksigner, ['sign', '--ks', ks.file, '--ks-type', 'JKS', '--ks-key-alias', ks.alias, '--ks-pass', 'pass:' + ks.storePass, '--key-pass', 'pass:' + ks.keyPass,
  '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true', '--v4-signing-enabled', 'false', '--min-sdk-version', String(MIN_SDK), '--out', final, aligned]);
const sum = sha256File(final);
writeFileSync(final + '.sha256', `${sum}  ${final.split('/').pop()}\n`);
console.log('APK:', final, '\nSHA-256:', sum);

// 5) verify; a debug certificate or a missing v2 signature makes the build fail
run('node', [join(root, 'scripts/verify-apk.mjs'), final, '--write-cert', join(outDir, 'CERTIFICATE.txt')], { stdio: 'inherit' });
