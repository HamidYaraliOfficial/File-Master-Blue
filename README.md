<p align="center"><img src="docs/logo.png" width="120" alt="File Master Blue logo"></p>

<h1 align="center">File Master Blue · فایل مستر</h1>
<p align="center"><b>Your files, organized, faster and smarter.</b><br>An offline-first, privacy-first file manager for Android (7.0+).<br>
By <b>Hamid &amp; Hamed Yarali</b> (حمید و حامد یارعلی)</p>

<p align="center"><a href="#english">English</a> · <a href="#فارسی">فارسی</a></p>

---

<a id="english"></a>
## English

### Overview
File Master Blue is a native-feeling Android utility (not a game) that manages files **without any permission**: it works only on the folders you grant through Android's system folder picker (Storage Access Framework). No internet, no ads, no analytics, no in-app purchases. The UI is HTML/CSS/JS shown in a single-Activity WebView; every file operation is done by a small Java bridge.

### Features (all implemented in v1.0.0)
| Area | What you get |
|---|---|
| Explorer | list / grid / compact / detailed views, sort, filter, multi-select, copy, move (copy → verify → delete original), rename, new folder, share, open with, properties, favorites, recents |
| Search | name/path search + type, size, date and extension filters, search history |
| Duplicates | exact duplicates by content (SHA-256, streaming; 64 KB head pre-filter); review first; at least one copy always stays |
| Similar photos | 64-bit dHash perceptual comparison, adjustable sensitivity, side-by-side compare; clearly labeled “similar”, never “identical” |
| Storage | category ring, folder analyzer, large files (10 MB … 1 GB or custom), insights, forecast from your own scan snapshots |
| Cleaner | empty folders, temp/leftover files, old installers, old large files; nothing is automatic |
| Archives | ZIP create (store/fast/normal/max, progress, cancel) and extract (list first, select entries, Zip-Slip and decompression-bomb guards, executables never run) |
| Verify | MD5 / SHA-1 / SHA-256, verify against a pasted checksum, compare two files (hash, text diff, images) |
| Organize | batch rename with live preview and conflict detection, auto-organizer rules (preview before moving), smart folders (saved filters) |
| Preview | images, video, audio, PDF (Android renderer), text, JSON, CSV, code with basic syntax highlighting |
| Private vault | AES-256-GCM chunked encryption, PBKDF2-HMAC-SHA256 (120k), per-file keys, auto-lock, screenshot/recents protection |
| APK manager | package, version, label, signing-certificate fingerprint, same-package/different-certificate warning |
| Queue | one-at-a-time operation queue with progress, cancel, pause between operations, timeline (can be turned off/cleared) |
| UI | Persian (RTL, Jalali calendar, Persian digits) and English (LTR), light/dark/system, 4 blue shades, text size, offline fonts |

### Not included in v1.0.0 (honest list)
Local Wi-Fi/Bluetooth transfer (use the Share sheet), cloud accounts, backup manager, biometric lock, password-protected ZIP, RAR/7Z/TAR/GZIP, similar-video detection, secure-delete tool (vault files are made unreadable by destroying their key), image editing/conversion, MediaStore/“whole storage” browsing, drag & drop, ads/PRO tier (everything is free).

### Screenshots
> Simulated: rendered from the real web UI in desktop Chromium with demo data and a test double of the Android bridge. They are **not** photos of a real phone.

<table>
<tr><td><img src="docs/screenshots/en/01-home.jpg" width="260" alt="home"></td><td><img src="docs/screenshots/en/02-files.jpg" width="260" alt="files"></td><td><img src="docs/screenshots/en/03-duplicates.jpg" width="260" alt="duplicates"></td></tr>
<tr><td><img src="docs/screenshots/en/04-similar.jpg" width="260" alt="similar"></td><td><img src="docs/screenshots/en/05-analyzer.jpg" width="260" alt="analyzer"></td><td><img src="docs/screenshots/en/06-archive.jpg" width="260" alt="archive"></td></tr>
<tr><td><img src="docs/screenshots/en/07-vault.jpg" width="260" alt="vault"></td><td><img src="docs/screenshots/en/08-cleaner.jpg" width="260" alt="cleaner"></td><td><img src="docs/screenshots/en/09-settings.jpg" width="260" alt="settings"></td></tr>
</table>

### Architecture
```
android/app/src/main/java/.../MainActivity.java   WebView host, virtual origin https://appassets.androidplatform.net/, streams (/__c content, /__t thumbs, /__p PDF, /__v vault), back button, lifecycle
.../Bridge.java        JS interface: FMB.call(id, op, args) -> background pool -> window.__fmbReply / __fmbProgress
.../Saf.java           Storage Access Framework helpers (list, create, copy, delete, rename)
.../Hashing, ZipGuard, DHash, VaultCrypto   pure Java core (unit-tested on a plain JVM)
.../VaultStore.java    encrypted vault in app-private storage
web/                   index.html, boot.js (ES5 polyfills + on-screen diagnostics), app.css, js/ (core, fm, screens, tools, tools2, settings, i18n, main)
scripts/               build-web, build-apk (offline), make-keystore, verify-apk, checks, screenshots, assets
tests/                 unit (JVM) + ui (Playwright/Chromium)
```
Compatibility: Android System WebView / Chrome 64+ (bundle target Chrome 61 / ES2018, polyfills in `boot.js`, no flex-gap/logical CSS; checked by `scripts/check-css.mjs`). minSdk 24, targetSdk 34, no native libraries.

### Build
**A) Offline, without Gradle/Maven/Google servers** (used for the delivered APK)
```bash
sudo apt-get install openjdk-21-jdk-headless aapt dalvik-exchange zipalign apksigner   # or Android build-tools
npm ci
npm run keystore        # creates ../Keystore (RSA 4096, 35 years) - once, keep it forever
npm run build:apk       # web bundle -> aapt -> javac -> dx -> zipalign -> apksigner (v1+v2+v3) -> verify
```
The script refuses to sign with a debug key and fails if the result is debug-signed or lacks v2. `android.jar` (API 34 stubs) is downloaded from GitHub and its SHA-256 is pinned.

**B) Android Studio / Gradle** (`android/`, AGP 8.7.3, Gradle 8.9, JDK 17): run `npm ci` then open `android/`; release signing comes from `android/keystore.properties` or environment variables. *This path was written but not executed in the original delivery environment.* No `gradlew` jar is included; run `gradle wrapper` once.

**C) GitHub Actions**: `.github/workflows/android-release.yml` (manual or `v*` tag). Secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. *Not executed here.*

Version: `package.json` → `versionName`; `versionCode = major*10000 + minor*100 + patch` (1.2.3 → 10203). Every release must be higher.

### Tests
```bash
npm run test:unit                 # 49 JVM tests: PBKDF2 vectors, vault crypto (tamper/truncate/reorder), Zip-Slip, dHash ...
node scripts/check-i18n.mjs && node scripts/check-css.mjs && npm run build:web && npm run check:es
python3 tests/ui/ui_test.py       # 23 Playwright cases: fa+en, RTL/LTR layouts, old-engine polyfills, error page ...
```
Not tested: a real Android phone/emulator. Please install the APK on a device and report problems (screenshot of the status screen helps).

### Privacy
No permissions, no network, no analytics. Settings, favorites and history stay on the device; the vault is encrypted with a key derived from your password. See the in-app policy (Settings → Privacy policy).

### Android limits
Only granted folders are visible; Android 11+ blocks choosing the whole storage, `Download` itself and `Android/data`. Other apps' private data is never accessible. Details: Settings → Android limits.

### License & credits
MIT (see `LICENSE`). Font: Vazirmatn, SIL OFL 1.1 (`web/fonts/OFL-Vazirmatn.txt`). © 2026 Hamid Yarali and Hamed Yarali. **Never commit the keystore or its password.**

---

<a id="فارسی"></a>
<div dir="rtl">

## فارسی

### معرفی
«فایل مستر» (File Master Blue) یک **برنامهٔ کاربردی** اندروید (نه بازی) برای مدیریت فایل است که **بدون هیچ مجوزی** کار می‌کند: فقط روی پوشه‌هایی کار می‌کند که خودت با انتخابگر پوشهٔ اندروید (Storage Access Framework) اجازه می‌دهی. بدون اینترنت، بدون تبلیغ، بدون آمارگیری و بدون خرید درون‌برنامه‌ای. رابط کاربری با HTML/CSS/JS در یک WebView تک‌Activity نمایش داده می‌شود و همهٔ عملیات فایل را یک پل کوچک Java انجام می‌دهد.

### امکانات (همه در نسخهٔ ۱٫۰٫۰ پیاده‌سازی شده‌اند)
| بخش | امکانات |
|---|---|
| مرورگر فایل | نمای فهرست / شبکه‌ای / فشرده / جزئیات، مرتب‌سازی، فیلتر، انتخاب چندتایی، کپی، انتقال (کپی ← بررسی ← حذف فایل اصلی)، تغییر نام، پوشهٔ جدید، اشتراک‌گذاری، باز کردن با…، مشخصات، علاقه‌مندی‌ها و اخیر |
| جست‌وجو | جست‌وجوی نام و مسیر + فیلتر نوع، حجم، تاریخ و پسوند، تاریخچهٔ جست‌وجو |
| فایل‌های تکراری | یافتن تکراری دقیق بر اساس محتوا (SHA-256 جریانی با پیش‌فیلتر ۶۴ کیلوبایت)؛ بازبینی پیش از حذف؛ همیشه دست‌کم یک نسخه می‌ماند |
| عکس‌های مشابه | مقایسهٔ ظاهری با dHash ۶۴ بیتی، حساسیت قابل تنظیم، مقایسهٔ کنار هم؛ «مشابه» هرگز «یکسان» معرفی نمی‌شود |
| حافظه | حلقهٔ دسته‌ها، تحلیل پوشه‌ها، فایل‌های حجیم (۱۰ مگابایت تا ۱ گیگابایت یا دلخواه)، بینش‌ها، پیش‌بینی از تصویرهای اسکن خودت |
| پاک‌سازی | پوشه‌های خالی، فایل‌های موقت و باقی‌مانده، نصاب‌های قدیمی، فایل‌های حجیم و قدیمی؛ هیچ‌چیز خودکار نیست |
| آرشیو | ساخت ZIP (بدون فشرده‌سازی/سریع/معمولی/بیشینه، پیشرفت، لغو) و استخراج (نمایش محتوا، انتخاب فایل‌ها، جلوگیری از Zip-Slip و بمب فشرده‌سازی، فایل اجرایی هرگز اجرا نمی‌شود) |
| بررسی | MD5 / SHA-1 / SHA-256، مقایسه با چک‌سام چسبانده‌شده، مقایسهٔ دو فایل (هش، تفاوت متن، تصویر) |
| سازمان‌دهی | تغییر نام گروهی با پیش‌نمایش و تشخیص تداخل، قانون‌های سازمان‌دهی (پیش‌نمایش پیش از جابه‌جایی)، پوشه‌های هوشمند |
| پیش‌نمایش | عکس، ویدئو، صوت، PDF (رندرر اندروید)، متن، JSON، CSV، کد با رنگ‌آمیزی ساده |
| گاوصندوق | رمزنگاری قطعه‌ای AES-256-GCM، PBKDF2-HMAC-SHA256 (۱۲۰ هزار)، کلید جدا برای هر فایل، قفل خودکار، محافظت از اسکرین‌شات |
| مدیریت APK | بسته، نسخه، نام، اثر انگشت گواهی، هشدار «همان بسته با گواهی متفاوت» |
| صف عملیات | اجرای عملیات یکی‌یکی با پیشرفت، لغو، توقف بین عملیات‌ها و تاریخچه (قابل خاموش/پاک‌کردن) |
| رابط | فارسی (راست‌به‌چپ، تقویم جلالی، ارقام فارسی) و انگلیسی، روشن/تیره/سیستم، ۴ طیف آبی، اندازهٔ متن، فونت آفلاین |

### در نسخهٔ ۱٫۰٫۰ نیست (فهرست صادقانه)
انتقال محلی Wi-Fi/بلوتوث (از «اشتراک‌گذاری» استفاده کن)، حساب‌های ابری، مدیریت پشتیبان، قفل بیومتریک، ZIP رمزدار، RAR/7Z/TAR/GZIP، تشخیص ویدئوی مشابه، ابزار حذف امن (فایل‌های گاوصندوق با نابود شدن کلید خوانده‌نشدنی می‌شوند)، ویرایش/تبدیل تصویر، مرور «کل حافظه» یا MediaStore، کشیدن و رها کردن، تبلیغات و نسخهٔ PRO (همه‌چیز رایگان است).

### تصاویر
> شبیه‌سازی‌شده: از خود رابط واقعی در Chromium دسکتاپ با داده‌های نمونه و یک پل آزمایشی ساخته شده‌اند؛ **عکس از گوشی واقعی نیستند**.

<table>
<tr><td><img src="docs/screenshots/fa/01-home.jpg" width="260" alt="home"></td><td><img src="docs/screenshots/fa/02-files.jpg" width="260" alt="files"></td><td><img src="docs/screenshots/fa/03-duplicates.jpg" width="260" alt="duplicates"></td></tr>
<tr><td><img src="docs/screenshots/fa/04-similar.jpg" width="260" alt="similar"></td><td><img src="docs/screenshots/fa/05-analyzer.jpg" width="260" alt="analyzer"></td><td><img src="docs/screenshots/fa/06-archive.jpg" width="260" alt="archive"></td></tr>
<tr><td><img src="docs/screenshots/fa/07-vault.jpg" width="260" alt="vault"></td><td><img src="docs/screenshots/fa/08-cleaner.jpg" width="260" alt="cleaner"></td><td><img src="docs/screenshots/fa/09-settings.jpg" width="260" alt="settings"></td></tr>
</table>

### ساخت
**الف) ساخت آفلاین بدون Gradle/Maven/سرورهای گوگل** (روش ساخت APK تحویلی)
```bash
sudo apt-get install openjdk-21-jdk-headless aapt dalvik-exchange zipalign apksigner   # یا Android build-tools
npm ci
npm run keystore        # ساخت ../Keystore (RSA 4096، ۳۵ سال) - فقط یک‌بار؛ برای همیشه نگهش دار
npm run build:apk       # بسته‌بندی وب ← aapt ← javac ← dx ← zipalign ← apksigner (v1+v2+v3) ← بررسی
```
اسکریپت امضا با کلید دیباگ را رد می‌کند و اگر نتیجه با کلید دیباگ امضا شده باشد یا v2 نداشته باشد شکست می‌خورد.

**ب) Android Studio / Gradle** (پوشهٔ `android/`): ابتدا `npm ci`. *این مسیر نوشته شده ولی در محیط ساخت اجرا نشده است.* فایل `gradlew` همراه نیست؛ یک‌بار `gradle wrapper` بزن.

**ج) GitHub Actions**: فایل `.github/workflows/android-release.yml` با Secretهای `ANDROID_KEYSTORE_BASE64`، `ANDROID_KEYSTORE_PASSWORD`، `ANDROID_KEY_ALIAS` و `ANDROID_KEY_PASSWORD`. *اجرا نشده است.*

نسخه: `package.json` ← `versionName`؛ `versionCode = major*10000 + minor*100 + patch`. در هر انتشار باید بالاتر برود.

### آزمایش
۴۹ آزمون JVM برای هستهٔ Java (بردارهای PBKDF2، رمزنگاری گاوصندوق، Zip-Slip، dHash …) و ۲۳ سناریوی Playwright روی Chromium (فارسی و انگلیسی، چیدمان RTL/LTR، موتور قدیمی، صفحهٔ خطا …) اجرا و قبول شده‌اند. **روی گوشی یا شبیه‌ساز واقعی آزمایش نشده است**؛ لطفاً APK را روی گوشی نصب کن و اگر مشکلی بود اسکرین‌شات صفحهٔ وضعیت را بفرست.

### حریم خصوصی و محدودیت‌ها
بدون مجوز، بدون شبکه. تنظیمات و تاریخچه فقط روی گوشی می‌مانند. فقط پوشه‌های اجازه‌داده‌شده دیده می‌شوند؛ اندروید ۱۱+ انتخاب کل حافظه، خود پوشهٔ Download و Android/data را مسدود می‌کند.

### مجوز و اعتبار
MIT (فایل `LICENSE`). فونت وزیرمتن با مجوز SIL OFL 1.1. © ۲۰۲۶ حمید یارعلی و حامد یارعلی. **کلید امضا و رمزش را هرگز در گیت‌هاب نگذار.**

</div>
