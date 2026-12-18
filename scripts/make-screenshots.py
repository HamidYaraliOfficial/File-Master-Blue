"""Builds store/README screenshots from the REAL web UI running in Chromium with the bridge test double.
These are simulations (demo data, desktop Chromium), NOT photos of a real phone.
Output: <out>/<lang>/NN-name.png (1600x900 story images) and <out>/portrait/<lang>/NN-name.png (900x1600 raw screens)."""
import base64, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tests', 'ui'))
from harness import Session, close_all, ROOT

OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '..', 'Screenshots'))
def b64(path): return base64.b64encode(open(path, 'rb').read()).decode()
FONT = {w: b64(os.path.join(ROOT, 'web/fonts/Vazirmatn-%s.woff2' % n)) for w, n in ((400, 'Regular'), (500, 'Medium'), (700, 'Bold'))}
MARK = b64(os.path.join(ROOT, 'store-assets/logo-512.png'))

TEXT = {
 'home': ({'en': ('Know where your storage goes', ['Live storage ring with real categories', 'Built from the folders you choose', 'Smart cleanup suggestions']), 'fa': ('ببین حافظه‌ات کجا می‌رود', ['حلقهٔ زندهٔ مصرف حافظه با دسته‌های واقعی', 'ساخته‌شده از پوشه‌هایی که خودت انتخاب می‌کنی', 'پیشنهادهای هوشمند پاک‌سازی'])}),
 'files': ({'en': ('Browse and manage files', ['List, grid, compact and detailed views', 'Copy, move, rename, share, delete', 'Persian and English file names']), 'fa': ('مرور و مدیریت فایل‌ها', ['نمای فهرست، شبکه‌ای، فشرده و جزئیات', 'کپی، انتقال، تغییر نام، اشتراک و حذف', 'پشتیبانی از نام فایل فارسی و انگلیسی'])}),
 'duplicates': ({'en': ('Find exact duplicates', ['Compared by real content (SHA-256)', 'You review every file before deleting', 'At least one copy always stays']), 'fa': ('یافتن فایل‌های تکراری', ['مقایسه بر اساس محتوای واقعی (SHA-256)', 'قبل از حذف همه‌چیز را خودت می‌بینی', 'همیشه دست‌کم یک نسخه می‌ماند'])}),
 'similar': ({'en': ('Spot look-alike photos', ['Perceptual hash, not just file names', 'Side-by-side comparison', 'Marked “similar”, never “identical”']), 'fa': ('عکس‌های مشابه را پیدا کن', ['اثر انگشت ظاهری، نه فقط نام فایل', 'مقایسهٔ کنار هم', '«مشابه» هرگز با «یکسان» اشتباه گرفته نمی‌شود'])}),
 'analyzer': ({'en': ('Understand your storage', ['Categories, folders and insights', 'Largest and oldest files', 'Forecast from real history']), 'fa': ('حافظه‌ات را بهتر بشناس', ['دسته‌ها، پوشه‌ها و بینش‌ها', 'بزرگ‌ترین و قدیمی‌ترین فایل‌ها', 'پیش‌بینی از تاریخچهٔ واقعی'])}),
 'archive': ({'en': ('Safe ZIP create & extract', ['Blocks dangerous paths (Zip-Slip)', 'Detects decompression bombs', 'Executables are never run']), 'fa': ('ساخت و استخراج ایمن ZIP', ['مسدودسازی مسیرهای خطرناک (Zip-Slip)', 'تشخیص بمب فشرده‌سازی', 'فایل اجرایی هرگز اجرا نمی‌شود'])}),
 'vault': ({'en': ('Private encrypted vault', ['AES-256-GCM encryption', 'Locks when the app goes to background', 'Protected from screenshots']), 'fa': ('گاوصندوق خصوصی رمزگذاری‌شده', ['رمزنگاری AES-256-GCM', 'قفل خودکار هنگام رفتن به پس‌زمینه', 'محافظت در برابر اسکرین‌شات'])}),
 'cleaner': ({'en': ('Reviewed, safe cleanup', ['Nothing is deleted automatically', 'Empty folders, temp and old files', 'Confirmation before every deletion']), 'fa': ('پاک‌سازی ایمن و بازبینی‌شده', ['هیچ‌چیز خودکار حذف نمی‌شود', 'پوشه‌های خالی، موقت و قدیمی', 'پیش از هر حذف تأیید می‌گیرد'])}),
 'settings': ({'en': ('Persian & English, light & dark', ['Full RTL and LTR layouts', 'Blue shades and text size', '100% offline: no ads, no permissions']), 'fa': ('فارسی و انگلیسی، روشن و تیره', ['چیدمان کامل راست‌به‌چپ و چپ‌به‌راست', 'طیف‌های آبی و اندازهٔ متن', 'کاملاً آفلاین؛ بدون تبلیغ و بدون مجوز'])}),
}
ORDER = ['home', 'files', 'duplicates', 'similar', 'analyzer', 'archive', 'vault', 'cleaner', 'settings']
CREDIT = {'en': 'File Master Blue  ·  Hamid & Hamed Yarali', 'fa': 'فایل مستر  ·  حمید و حامد یارعلی'}

def compose(page, lang, shot_png, title, bullets, out):
    rtl = lang == 'fa'
    css_font = ''.join("@font-face{font-family:V;font-weight:%d;src:url(data:font/woff2;base64,%s) format('woff2')}" % (w, d) for w, d in FONT.items())
    items = ''.join('<li><i></i><span>%s</span></li>' % b for b in bullets)
    html = """<!doctype html><html dir="%s" lang="%s"><head><meta charset="utf-8"><style>%s
    *{box-sizing:border-box;margin:0}html,body{width:1600px;height:900px;overflow:hidden}body{font-family:V,sans-serif;color:#fff;background:#092B55;direction:ltr}.stage{position:absolute;left:0;top:0;width:1600px;height:900px;overflow:hidden;background:linear-gradient(135deg,#092B55 0%%,#0F4AA8 55%%,#1565D8 100%%);direction:%s}
    .c1,.c2{position:absolute;border-radius:50%%;background:rgba(255,255,255,.06)}.c1{width:760px;height:760px;top:-260px;%s:-200px}.c2{width:520px;height:520px;bottom:-240px;%s:420px}
    .wrap{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 120px}
    .txt{width:760px}.brand{display:flex;align-items:center;margin-bottom:46px}.brand img{width:68px;height:68px;border-radius:16px;box-shadow:0 8px 24px rgba(0,0,0,.3)}
    .brand b{font-size:30px;font-weight:700;%s:18px}h1{font-size:68px;line-height:1.28;font-weight:700;margin-bottom:38px}
    ul{list-style:none;padding:0}li{display:flex;align-items:center;font-size:31px;font-weight:500;margin:20px 0;opacity:.95}
    li i{flex:none;width:34px;height:34px;border-radius:50%%;background:#2979FF;border:3px solid #fff;%s:18px;position:relative}
    li i:after{content:"";position:absolute;left:9px;top:5px;width:8px;height:15px;border:solid #fff;border-width:0 4px 4px 0;transform:rotate(45deg)}
    .credit{position:absolute;bottom:34px;%s:120px;font-size:22px;opacity:.7}
    .phone{width:452px;height:796px;border-radius:58px;background:#050B16;padding:13px;box-shadow:0 40px 90px rgba(0,0,0,.5),inset 0 0 0 3px #26354d;position:relative}
    .phone img{width:100%%;height:100%%;border-radius:46px;display:block;object-fit:cover;object-position:top}
    .phone:before{content:"";position:absolute;top:24px;left:50%%;margin-left:-44px;width:88px;height:20px;border-radius:12px;background:#050B16;z-index:2}
    </style></head><body><div class="stage"><div class="c1"></div><div class="c2"></div><div class="wrap">
    <div class="txt"><div class="brand"><img src="data:image/png;base64,%s"><b>%s</b></div><h1>%s</h1><ul>%s</ul></div>
    <div class="phone"><img src="data:image/png;base64,%s"></div></div><div class="credit">%s</div></div></body></html>""" % (
        'rtl' if rtl else 'ltr', lang, css_font, 'rtl' if rtl else 'ltr', 'left' if rtl else 'right', 'right' if rtl else 'left',
        'margin-right' if rtl else 'margin-left', 'margin-left' if rtl else 'margin-right', 'right' if rtl else 'left',
        MARK, 'فایل مستر' if rtl else 'File Master Blue', title, items, b64(shot_png), CREDIT[lang])
    page.set_content(html); page.evaluate('document.fonts.ready'); page.wait_for_timeout(150)
    page.screenshot(path=out, type='png')

def run(lang):
    d1 = os.path.join(OUT, lang); d2 = os.path.join(OUT, 'portrait', lang); os.makedirs(d1, exist_ok=True); os.makedirs(d2, exist_ok=True)
    s = Session(lang, 450, 800, dpr=2, init_scripts=['window.__mockScale = 8;'])
    comp_page = s.browser.new_context(viewport={'width': 1600, 'height': 900}, device_scale_factor=1).new_page()
    p = s.open(); t = s.t
    def shot(name, idx):
        p.wait_for_selector('.toast', state='detached', timeout=6000); p.wait_for_timeout(350); raw = os.path.join(d2, '%02d-%s.png' % (idx, name)); p.screenshot(path=raw)
        title, bullets = TEXT[name][0][lang] if isinstance(TEXT[name], tuple) else TEXT[name][lang]
        compose(comp_page, lang, raw, title, bullets, os.path.join(d1, '%02d-%s.png' % (idx, name)))
    s.tab('files'); p.click('text=' + t('add_folder')); p.wait_for_timeout(250)
    s.tab('home'); p.click('text=' + t('scan_storage')); p.wait_for_timeout(900); shot('home', 1)
    s.tab('files'); p.click('.rows .row >> nth=0'); p.wait_for_timeout(250); p.click('.row >> text=Documents'); p.wait_for_timeout(350); shot('files', 2)
    s.tab('tools'); p.click('.tcard >> text=' + t('tool_dupes')); p.wait_for_timeout(300); p.click('text=' + t('start_scan')); p.wait_for_timeout(700); p.click('text=' + t('auto_select')); p.wait_for_timeout(300); shot('duplicates', 3); s.back()
    p.click('.tcard >> text=' + t('tool_similar')); p.wait_for_timeout(300); p.click('text=' + t('start_scan')); p.wait_for_timeout(800); shot('similar', 4); s.back()
    p.click('.tcard >> text=' + t('tool_analyzer')); p.wait_for_timeout(500); shot('analyzer', 5); s.back()
    p.click('.tcard >> text=' + t('tool_archive')); p.wait_for_timeout(300); p.click('.seg button >> nth=1'); p.wait_for_timeout(200); p.click('text=' + t('choose_zip')); p.wait_for_timeout(700); shot('archive', 6); s.back()
    p.click('.tcard >> text=' + t('tool_vault')); p.wait_for_timeout(300); p.fill('#pw1', 'demo-password-1'); p.fill('#pw2', 'demo-password-1'); p.click('.btn.primary'); p.wait_for_timeout(500)
    p.click('text=' + t('vault_add')); p.wait_for_timeout(300); p.click('.modal .btn.primary'); p.wait_for_timeout(600); shot('vault', 7); s.back()
    p.click('.tcard >> text=' + t('tool_cleaner')); p.wait_for_timeout(500); p.click('.card.flat .fill >> nth=1'); p.wait_for_timeout(300); shot('cleaner', 8); s.back()
    s.tab('settings'); p.click('.seg button >> nth=2'); p.wait_for_timeout(400); shot('settings', 9)
    assert not s.errors and not s.external, (s.errors, s.external)
    s.close()

if __name__ == '__main__':
    for lang in ('fa', 'en'): run(lang)
    print('screenshots ->', OUT)
