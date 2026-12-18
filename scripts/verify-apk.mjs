// Verifies a release APK: signatures (v1/v2/v3), not signed with a debug key, no permissions, not debuggable, aligned.
import { writeFileSync } from 'node:fs';
import { need, run, APP_ID, VERSION_CODE, pkg, MIN_SDK, TARGET_SDK } from './lib.mjs';

const apk = process.argv[2];
if (!apk) { console.error('usage: node scripts/verify-apk.mjs <apk> [--write-cert file]'); process.exit(2); }
const apksigner = need('apksigner', 'sudo apt-get install apksigner  (or Android build-tools).', ['/usr/bin/apksigner']);
const aapt = need('aapt', 'sudo apt-get install aapt');
const zipalign = need('zipalign', 'sudo apt-get install zipalign');
const sig = run(apksigner, ['verify', '--verbose', '--print-certs', apk]);
// apksigner skips the v1 check when minSdk >= 24, so ask it explicitly to verify the JAR signature too
const sigV1 = run(apksigner, ['verify', '--verbose', '--min-sdk-version', '23', apk]);
const badging = run(aapt, ['dump', 'badging', apk]);
const problems = [];
const must = (cond, msg) => { if (!cond) problems.push(msg); };
const v = (n) => new RegExp(`Verified using v${n} scheme[^:]*:\\s*true`).test(n === 1 ? sigV1 : sig);
must(v(1), 'v1 (JAR) signature missing'); must(v(2), 'v2 signature missing'); must(v(3), 'v3 signature missing');
const dn = (/certificate DN:\s*(.*)/.exec(sig) || [])[1] || '';
must(dn.length > 0, 'cannot read certificate DN');
must(!/Android Debug/i.test(dn), 'APK is signed with the Android DEBUG key (Cafe Bazaar rejects this)');
must(/CN=Hamid Yarali/.test(dn), 'certificate owner does not contain the developer name: ' + dn);
must(new RegExp(`package: name='${APP_ID}' versionCode='${VERSION_CODE}' versionName='${pkg.version}'`).test(badging), 'package/version mismatch');
must(new RegExp(`sdkVersion:'${MIN_SDK}'`).test(badging) && new RegExp(`targetSdkVersion:'${TARGET_SDK}'`).test(badging), 'sdk versions are not 24/34');
must(!/uses-permission/.test(badging), 'APK declares permissions: ' + (badging.match(/uses-permission[^\n]*/g) || []).join(', '));
must(!/application-debuggable/.test(badging), 'APK is debuggable');
must(!/native-code/.test(badging), 'APK contains native code');
let aligned = true; try { run(zipalign, ['-c', '4', apk]); } catch (e) { aligned = false; } must(aligned, 'APK is not 4-byte aligned');
const cert = ['SHA-256', 'SHA-1'].map((a) => (new RegExp(`certificate ${a} digest:\\s*(\\w+)`).exec(sig) || [])[1]);
const report = [`APK        : ${apk.split('/').pop()}`, `Package    : ${APP_ID}`, `Version    : ${pkg.version} (versionCode ${VERSION_CODE})`, `Signed v1/v2/v3: ${v(1)}/${v(2)}/${v(3)}`, `Certificate: ${dn}`,
  `Cert SHA-256: ${cert[0]}`, `Cert SHA-1  : ${cert[1]}`, `Permissions: none`, `Debuggable : no`, `zipalign   : ${aligned ? 'ok' : 'FAILED'}`].join('\n');
console.log(report);
const i = process.argv.indexOf('--write-cert'); if (i > 0) writeFileSync(process.argv[i + 1], report + '\n');
if (problems.length) { console.error('\nVERIFICATION FAILED:\n - ' + problems.join('\n - ')); process.exit(1); }
console.log('\nVerification OK');
