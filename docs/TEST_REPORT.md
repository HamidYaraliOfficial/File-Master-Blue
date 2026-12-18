# TEST REPORT — File Master Blue v1.0.0 (گزارش آزمایش)

Honest summary / خلاصهٔ صادقانه: everything below was really executed in the build environment (Linux, JDK 21, Chromium).
**Nothing was run on a real Android phone or emulator.** The Android-specific Java (Bridge, Saf, MainActivity, VaultStore) was
compiled against the Android 34 API stubs (compile-checked) but not executed.
هیچ‌چیز روی گوشی یا شبیه‌ساز واقعی اجرا نشده است. کد Java وابسته به اندروید فقط کامپایل‌چک شده، اجرا نشده.

## What ran and passed
| Check | Result |
|---|---|
| Pure-Java core on a JVM (`npm run test:unit`) | 49 / 49 passed: PBKDF2-HMAC-SHA256 vectors (verified against Python hashlib), SHA-256, vault AES-GCM roundtrip at chunk boundaries, tamper / wrong key / truncation / chunk-reorder detection, AAD binding, Zip-Slip path rules (incl. Persian names), executable flag, bomb ratio, dHash |
| i18n completeness (`scripts/check-i18n.mjs`) | 494 keys used, 496 defined in fa and en, placeholders identical |
| CSS old-WebView guard (`scripts/check-css.mjs`) | no flex-gap / logical properties / inset / aspect-ratio etc. |
| JS output syntax (`es-check es2018`) | OK; esbuild target chrome61 |
| UI tests (Playwright + Chromium, virtual origin `https://appassets.androidplatform.net/`, Android UA, touch) | 23 / 23 passed (list below) |
| Java compile against android.jar (API 34) | OK (javac --release 8) |
| APK verification (`scripts/verify-apk.mjs`) | package `com.hamidyarali.filemasterblue`, versionCode 10000, versionName 1.0.0, minSdk 24, targetSdk 34, signed v1+v2+v3, certificate CN=Hamid Yarali (not "Android Debug"), no permissions, not debuggable, no native code, zipalign OK |
| Clean rebuild from delivered Source (`npm ci`) | payload identical to the delivered APK (23 non-signature entries, SHA-256 equal) |

APK certificate report:
```
APK        : file-master-blue-1.0.0-release.apk
Package    : com.hamidyarali.filemasterblue
Version    : 1.0.0 (versionCode 10000)
Signed v1/v2/v3: true/true/true
Certificate: CN=Hamid Yarali, OU=File Master Blue, O=Hamid Yarali
Cert SHA-256: 177fa1f150d2ab2b73593fd2376dac352c0f608423a92a092f070931e774019b
Cert SHA-1  : b5024398f82dc5f97366eda00cdd3e3b90de13a5
Permissions: none
Debuggable : no
zipalign   : ok
```

## UI test cases (each runs in Persian RTL and English LTR where marked _fa/_en)
```
PASS boot_fa
PASS files_browse_fa
PASS selection_copy_delete_fa
PASS preview_text_code_csv_fa
PASS scan_tools_fa
PASS search_fa
PASS archive_hash_rename_fa
PASS vault_settings_fa
PASS layout_fa
PASS boot_en
PASS files_browse_en
PASS selection_copy_delete_en
PASS preview_text_code_csv_en
PASS scan_tools_en
PASS search_en
PASS archive_hash_rename_en
PASS vault_settings_en
PASS layout_en
PASS onboarding_first_run
PASS dark_and_accent
PASS old_engine_polyfills
PASS error_page_on_broken_bundle
PASS error_page_on_stuck_loading
```
What they cover: boot without JS errors and **zero external requests**; `dir/lang`; no missing translation keys; browsing, breadcrumb and Android Back
semantics (`'menu'`/`'exit'`); long-press selection; copy; delete never happens before confirmation; text/code/CSV/PDF preview; scan; large files;
duplicates (at least one copy per group always stays, nothing deleted before confirmation); similar photos; analyzer; cleaner (no automatic delete);
forecast empty state; APK manager; downloads; search (Persian and English, filters); ZIP create; ZIP extract listing with blocked path + executable warnings;
checksum match / mismatch; batch rename preview with conflict blocking; vault (weak password rejected, FLAG_SECURE requested, locks on `pagehide`, wrong password,
unlock); language switch persisted; no horizontal overflow and non-overlapping header at 393×851, 640×360 and 851×393 in both directions; dark theme;
first-run onboarding; **old-engine test** (WeakRef, FinalizationRegistry, flat, flatMap, at, replaceAll, fromEntries, allSettled, replaceChildren, globalThis removed → polyfills restore them and the app runs);
**error page test** (broken bundle prints stage, error, WebView/Chrome version and screen size; a stuck load prints the diagnostics after ~12 s).

## What was NOT done / limits of these tests
- No real device or emulator: SAF behaviour of different storage providers, WebView media streaming, PdfRenderer, thumbnails, share/open intents, FLAG_SECURE and lifecycle were not exercised.
- The UI tests use a **test double** of the bridge (`tests/ui/mock-bridge.js`); it proves the UI logic, not the Java code.
- Gradle/Android Studio build and the GitHub Actions workflow were written but **not executed**; no `gradlew` jar is included.
- No apktool-based build (no decoded WebView-shell template was provided); javac + aapt + dx + apksigner were used instead.
- CSS layout equivalence for Chrome < 87 was handled by not using the new CSS at all (checked statically); it was not tested on an old WebView binary.
- Performance on very large folders (100k+ files) and low-end phones was not measured.
- Screenshots are simulations (demo data, desktop Chromium), not photos of a real phone.
