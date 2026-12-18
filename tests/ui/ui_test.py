"""UI tests (Playwright + Chromium) against the real built web app and a bridge test double.
Run: python3 tests/ui/ui_test.py   (needs: pip install playwright + a Chromium build)"""
import sys, traceback, re
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from harness import Session, T, close_all

RESULTS = []
CASES = []
def case(name):
    def deco(fn):
        def run():
            try:
                fn(); RESULTS.append((name, True, ''))
                print('PASS', name)
            except Exception as e:
                tb = traceback.extract_tb(e.__traceback__); ln = [f.lineno for f in tb if f.filename.endswith('ui_test.py')][-1:]; RESULTS.append((name, False, repr(e)[:300])); print('FAIL', name, 'line', ln, '->', repr(e)[:400])
            finally:
                close_all()
        run.__name__ = name; CASES.append(run); return run
    return deco

def clean(s, label):
    assert not s.errors, label + ' JS errors: ' + '; '.join(s.errors[:3])
    assert not s.external, label + ' external requests: ' + ', '.join(s.external[:3])

def add_folder_and_open(s):
    s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200)
    s.page.click('.rows .row >> nth=0'); s.page.wait_for_timeout(250)

def count_rows(s): return s.page.locator('.main .row, .main .fcell').count()
def no_h_overflow(s, label):
    ov = s.page.evaluate("(function(){var m=document.querySelector('.main'); return [document.documentElement.scrollWidth, innerWidth, m.scrollWidth, m.clientWidth]})()")
    assert ov[0] <= ov[1] + 1 and ov[2] <= ov[3] + 1, '%s horizontal overflow %s' % (label, ov)

for lang in ('fa', 'en'):
    @case('boot_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open()
        d = s.page.evaluate("[document.documentElement.dir, document.documentElement.lang, document.title]")
        assert d[0] == ('rtl' if lang == 'fa' else 'ltr') and d[1] == lang, d
        assert s.page.locator('.hero').count() == 1
        assert s.page.evaluate("typeof window.__ic.back") == 'function'
        assert s.page.evaluate("(window.__missing||[]).length") == 0, s.page.evaluate("window.__missing")
        clean(s, 'boot'); s.close()

    @case('files_browse_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); add_folder_and_open(s)
        txt = s.page.inner_text('.main')
        assert 'Documents' in txt and 'Pictures' in txt and 'پوشه فارسی' in txt, txt[:200]
        s.page.click('.row >> text=Documents'); s.page.wait_for_timeout(250)
        txt = s.page.inner_text('.main'); assert 'report.pdf' in txt and 'گزارش سالانه.pdf' in txt, txt[:300]
        assert s.back() == 'menu'                       # up to the location root
        s.page.click('.row >> text=Pictures'); s.page.wait_for_timeout(250); assert 'Trip' in s.page.inner_text('.main')
        assert s.back() == 'menu'                       # up
        assert s.back() == 'menu'                       # to the folders list
        assert s.back() == 'menu'                       # to the Home tab
        assert s.back() == 'exit'
        no_h_overflow(s, 'files'); clean(s, 'files'); s.close()

    @case('selection_copy_delete_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); add_folder_and_open(s)
        s.page.click('text=Documents'); s.page.wait_for_timeout(250)
        s.page.locator('.row', has_text='notes.txt').first.dispatch_event('contextmenu')
        # long press via pointer events
        row = s.page.locator('.row', has_text='notes.txt').first; bb = row.bounding_box()
        s.page.mouse.move(bb['x'] + 40, bb['y'] + 20); s.page.mouse.down(); s.page.wait_for_timeout(600); s.page.mouse.up(); s.page.wait_for_timeout(150)
        assert s.page.locator('.selbar:not(.hide)').count() == 1, 'selection bar missing'
        s.page.click('.selbar button >> nth=0')  # copy
        s.page.wait_for_selector('.sheet'); s.page.click('.sheet .row >> nth=0'); s.page.wait_for_timeout(250)
        s.page.click('.sheet .btn.primary'); s.page.wait_for_timeout(250)   # select this folder
        s.page.click('.modal .btn.primary'); s.page.wait_for_timeout(500)     # confirm
        assert 'copy' in s.bridge_ops(), s.bridge_ops()
        # delete flow needs confirmation modal showing count
        row = s.page.locator('.row', has_text='data.csv').first; bb = row.bounding_box()
        s.page.mouse.move(bb['x'] + 40, bb['y'] + 20); s.page.mouse.down(); s.page.wait_for_timeout(600); s.page.mouse.up(); s.page.wait_for_timeout(150)
        s.page.click('.selbar button.dangerc'); s.page.wait_for_selector('.modal')
        assert 'data.csv' in s.page.inner_text('.modal')
        s.page.click('.modal .btn.ghost'); s.page.wait_for_timeout(150)
        assert 'delete' not in s.bridge_ops(), 'deleted without confirmation'
        s.page.click('.selbar button.dangerc'); s.page.wait_for_selector('.modal'); s.page.click('.modal .btn.danger'); s.page.wait_for_timeout(500)
        assert 'delete' in s.bridge_ops()
        clean(s, 'copy/delete'); s.close()

    @case('preview_text_code_csv_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); add_folder_and_open(s); s.page.click('text=Documents'); s.page.wait_for_timeout(250)
        s.page.click('.row >> text=notes.txt'); s.page.wait_for_timeout(300)
        assert 'سلام دنیا' in s.page.inner_text('.main')
        s.back(); s.page.click('.row >> text=script.js'); s.page.wait_for_timeout(300)
        assert s.page.locator('.code .k').count() >= 1, 'syntax highlight missing'
        s.back(); s.page.click('.row >> text=data.csv'); s.page.wait_for_timeout(300)
        assert s.page.locator('table.t').count() == 1
        s.back(); s.page.click('.row >> text=report.pdf'); s.page.wait_for_timeout(300)
        assert s.page.locator('img.pdfpg').count() == 3
        clean(s, 'preview'); s.close()

    @case('scan_tools_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200); s.tab('home')
        s.page.click('text=' + s.t('scan_storage')); s.page.wait_for_timeout(700)
        assert s.page.locator('.legend span').count() >= 3, 'legend missing after scan'
        assert 'Download' not in '' and s.page.locator('.ring svg circle').count() >= 3
        # large files
        s.tab('tools'); s.page.click('.tcard >> text=' + s.t('tool_large')); s.page.wait_for_timeout(300)
        txt = s.page.inner_text('.main'); assert 'big.iso' in txt and 'movie.mp4' in txt and 'IMG_001' not in txt, txt[:300]
        no_h_overflow(s, 'large'); s.back()
        # duplicates
        s.page.click('.tcard >> text=' + s.t('tool_dupes')); s.page.wait_for_timeout(300)
        s.page.click('text=' + s.t('start_scan')); s.page.wait_for_timeout(600)
        assert s.page.locator('.group').count() >= 2, 'duplicate groups missing'
        s.page.click('text=' + s.t('auto_select')); s.page.wait_for_timeout(200)
        for g in range(s.page.locator('.group').count()):
            total = s.page.locator('.group').nth(g).locator('.row').count(); on = s.page.locator('.group').nth(g).locator('.row.sel').count()
            assert 0 < on < total, 'group %d must keep at least one copy (%d/%d)' % (g, on, total)
        s.page.click('.btn.danger'); s.page.wait_for_selector('.modal'); assert 'delete' not in s.bridge_ops()
        s.page.click('.modal .btn.ghost'); s.back()
        # similar
        s.page.click('.tcard >> text=' + s.t('tool_similar')); s.page.wait_for_timeout(300); s.page.click('text=' + s.t('start_scan')); s.page.wait_for_timeout(600)
        assert s.page.locator('.group .thumbrow img').count() >= 2; s.back()
        # analyzer + cleaner + forecast + apk + downloads
        s.page.click('.tcard >> text=' + s.t('tool_analyzer')); s.page.wait_for_timeout(300)
        assert s.page.locator('.ring svg').count() == 1; s.page.click('.seg button >> nth=1'); s.page.wait_for_timeout(200); assert 'Pictures' in s.page.inner_text('.main'); s.back()
        s.page.click('.tcard >> text=' + s.t('tool_cleaner')); s.page.wait_for_timeout(300)
        assert 'delete' not in s.bridge_ops(); assert s.page.locator('.card.flat .chk').count() >= 3; s.back()
        s.page.click('.tcard >> text=' + s.t('tool_forecast')); s.page.wait_for_timeout(300); assert s.page.locator('.empty').count() == 1; s.back()
        s.page.click('.tcard >> text=' + s.t('tool_apk')); s.page.wait_for_timeout(300); assert 'setup.apk' in s.page.inner_text('.main'); s.back()
        s.page.click('.tcard >> text=' + s.t('tool_downloads')); s.page.wait_for_timeout(300); assert 'movie.mp4' in s.page.inner_text('.main'); s.back()
        clean(s, 'tools'); s.close()

    @case('search_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200)
        s.page.click('.hdr-btn[aria-label="%s"]' % s.t('search')); s.page.wait_for_timeout(200)
        s.page.click('.empty .btn.primary'); s.page.wait_for_timeout(700)
        s.page.fill('.inline-in input', 'report'); s.page.wait_for_timeout(500)
        txt = s.page.inner_text('.main'); assert 'report.pdf' in txt and 'IMG_001' not in txt
        s.page.fill('.inline-in input', 'گزارش'); s.page.wait_for_timeout(500); assert 'گزارش سالانه.pdf' in s.page.inner_text('.main')
        s.page.click('.chip >> text=' + s.t('cat_image')); s.page.fill('.inline-in input', ''); s.page.wait_for_timeout(400)
        assert 'IMG_001' in s.page.inner_text('.main') and 'report.pdf' not in s.page.inner_text('.main')
        clean(s, 'search'); s.close()

    @case('archive_hash_rename_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200); s.tab('tools')
        s.page.click('.tcard >> text=' + s.t('tool_archive')); s.page.wait_for_timeout(250)
        s.page.click('text=' + s.t('add_files')); s.page.wait_for_timeout(300)
        s.page.click('.btn >> text=' + s.t('choose') + ' >> nth=0'); s.page.wait_for_selector('.sheet')
        s.page.click('.sheet .row >> nth=0'); s.page.wait_for_timeout(250); s.page.click('.sheet .btn.primary'); s.page.wait_for_timeout(250)
        s.page.click('text=' + s.t('create_zip')); s.page.wait_for_timeout(600)
        assert s.page.locator('.okb').count() >= 1 and 'zip' in s.bridge_ops(), s.bridge_ops()
        s.page.click('.seg button >> nth=1'); s.page.wait_for_timeout(150)
        s.page.click('text=' + s.t('choose_zip')); s.page.wait_for_timeout(500)
        txt = s.page.inner_text('.main'); assert '../evil.sh' in txt and s.t('blocked') in txt, txt[:400]
        assert s.page.locator('.banner.warn').count() >= 2; s.back()
        # hash
        s.page.click('.tcard >> text=' + s.t('tool_hash')); s.page.wait_for_timeout(200); s.page.click('text=' + s.t('choose_file')); s.page.wait_for_timeout(500)
        sha = s.page.locator('.card .ltr').nth(3).inner_text().strip(); assert len(sha) == 64, sha
        s.page.fill('input[placeholder]', sha); s.page.wait_for_timeout(150); assert s.page.locator('.banner.okb').count() == 1
        s.page.fill('input[placeholder]', 'a' * 64); s.page.wait_for_timeout(150); assert s.page.locator('.banner.err').count() == 1; s.back()
        # rename
        s.page.click('.tcard >> text=' + s.t('tool_rename')); s.page.wait_for_timeout(300); s.page.click('.sheet .row >> nth=0'); s.page.wait_for_timeout(250)
        s.page.click('.sheet .row >> text=Documents'); s.page.wait_for_timeout(250)
        s.page.click('.sheet .btn.primary'); s.page.wait_for_timeout(500)
        s.page.fill('input >> nth=2', 'x_'); s.page.wait_for_timeout(250)   # fields: find, replace, prefix
        txt = s.page.inner_text('.main'); assert '→ x_report.pdf' in txt, txt[:500]
        assert s.page.locator('.btn.primary[disabled]').count() == 0, 'apply should be enabled'
        s.page.fill('input >> nth=2', ''); s.page.fill('input >> nth=0', 'report copy'); s.page.fill('input >> nth=1', 'report'); s.page.wait_for_timeout(250)
        assert s.page.locator('.badge.err').count() >= 1, 'renaming "report copy.pdf" to the existing "report.pdf" must be flagged'
        assert s.page.locator('.btn.primary[disabled]').count() == 1, 'apply must be disabled while there is a conflict'
        clean(s, 'archive/hash/rename'); s.close()

    @case('vault_settings_%s' % lang)
    def _(lang=lang):
        s = Session(lang); s.open(); s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200); s.tab('tools')
        s.page.click('.tcard >> text=' + s.t('tool_vault')); s.page.wait_for_timeout(300)
        s.page.fill('#pw1', 'short'); s.page.fill('#pw2', 'short'); s.page.click('.btn.primary'); s.page.wait_for_timeout(150); assert s.t('pw_short') in s.toast()
        s.page.fill('#pw1', 'correct horse'); s.page.fill('#pw2', 'correct horse'); s.page.click('.btn.primary'); s.page.wait_for_timeout(500)
        assert s.page.evaluate('window.__secure') is True, 'FLAG_SECURE not requested'
        s.page.click('text=' + s.t('vault_add')); s.page.wait_for_timeout(300); s.page.click('.modal .btn.primary'); s.page.wait_for_timeout(500)
        assert 'report.pdf' in s.page.inner_text('.main')
        s.page.evaluate("window.dispatchEvent(new Event('pagehide'))"); s.page.wait_for_timeout(300)
        assert 'vaultLock' in s.bridge_ops() and s.page.locator('#pw0').count() == 1, 'vault must lock when app goes to background'
        s.page.fill('#pw0', 'wrong'); s.page.click('.btn.primary'); s.page.wait_for_timeout(300); assert s.t('pw_wrong') in s.toast()
        s.page.fill('#pw0', 'correct horse'); s.page.click('.btn.primary'); s.page.wait_for_timeout(300); assert 'report.pdf' in s.page.inner_text('.main')
        s.back(); s.page.wait_for_timeout(200); assert s.page.evaluate('window.__secure') is False
        s.tab('settings'); s.page.wait_for_timeout(200)
        other = 'en' if lang == 'fa' else 'fa'
        s.page.click('.seg button >> nth=%d' % (1 if lang == 'fa' else 0)); s.page.wait_for_timeout(300)
        assert s.page.evaluate('document.documentElement.dir') == ('ltr' if lang == 'fa' else 'rtl')
        assert s.page.evaluate("JSON.parse(localStorage.getItem('fmb.prefs')).lang") == other
        no_h_overflow(s, 'settings'); clean(s, 'vault/settings'); s.close()

    @case('layout_%s' % lang)
    def _(lang=lang):
        for (w, h) in ((393, 851), (640, 360), (851, 393)):
            s = Session(lang, w, h); s.open(); s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200); s.page.click('.rows .row >> nth=0'); s.page.wait_for_timeout(250)
            for tab in ('home', 'files', 'tools', 'settings'):
                s.tab(tab); no_h_overflow(s, '%s %dx%d' % (tab, w, h))
            # header title and back/actions must not overlap in either direction
            s.tab('files'); s.page.click('.hdr-btn[aria-label="%s"]' % s.t('search')); s.page.wait_for_timeout(200)
            boxes = s.page.evaluate("Array.from(document.querySelectorAll('.hdr > *')).map(function(e){var r=e.getBoundingClientRect(); return [r.left,r.right]})")
            boxes.sort(); 
            for a, b in zip(boxes, boxes[1:]): assert a[1] <= b[0] + 1, 'header items overlap %s' % boxes
            tabs = s.page.evaluate("Array.from(document.querySelectorAll('.tab')).map(function(e){var r=e.getBoundingClientRect(); return [Math.round(r.left),Math.round(r.right)]})")
            assert len(tabs) == 4; clean(s, 'layout'); s.close()

@case('onboarding_first_run')
def _():
    s = Session('fa', seed_prefs=False); s.open(wait=False); s.page.wait_for_selector('#boot', state='detached', timeout=8000)
    s.page.wait_for_selector('.modal'); assert s.page.locator('.slide').count() == 1
    for i in range(3): s.page.click('.modal .btn.primary'); s.page.wait_for_timeout(200)
    s.page.wait_for_timeout(500)
    prefs = s.page.evaluate("JSON.parse(localStorage.getItem('fmb.prefs'))"); assert prefs['onboarded'] is True and prefs['lang'] in ('fa', 'en'), prefs
    assert 'pickTree' in s.bridge_ops(), 'first run should offer to add a folder'
    assert s.page.evaluate("JSON.parse(localStorage.getItem('fmb.locs')).length") == 1
    clean(s, 'onboarding'); s.close()

@case('dark_and_accent')
def _():
    s = Session('en', dark=True, extra_prefs={'theme': 'system'}); s.open()
    assert s.page.evaluate("document.documentElement.getAttribute('data-theme')") == 'dark'
    bg = s.page.evaluate("getComputedStyle(document.body).backgroundColor"); assert bg != 'rgb(244, 248, 255)', bg
    clean(s, 'dark'); s.close()

@case('old_engine_polyfills')
def _():
    kill = """(function(){
      try{ delete window.WeakRef; delete window.FinalizationRegistry; }catch(e){}
      ['flat','flatMap','at'].forEach(function(k){ try{ Object.defineProperty(Array.prototype,k,{value:undefined,configurable:true,writable:true}); delete Array.prototype[k]; }catch(e){} });
      try{ delete String.prototype.replaceAll; delete String.prototype.at; delete Object.fromEntries; delete Promise.allSettled; delete Element.prototype.replaceChildren; }catch(e){}
      try{ delete window.globalThis; }catch(e){}
      window.__killed = [typeof WeakRef, typeof [].flat, typeof [].at, typeof ''.replaceAll, typeof Object.fromEntries, typeof Promise.allSettled, typeof Element.prototype.replaceChildren].join(',');
    })();"""
    s = Session('fa', init_scripts=[kill]); s.open()
    assert s.page.evaluate('window.__killed').count('undefined') >= 5, s.page.evaluate('window.__killed')
    after = s.page.evaluate("[typeof WeakRef, typeof [].flat, typeof [].at, typeof ''.replaceAll, typeof Object.fromEntries, typeof Promise.allSettled, typeof Element.prototype.replaceChildren].join(',')")
    assert 'undefined' not in after, 'polyfills missing: ' + after
    s.tab('files'); s.page.click('text=' + s.t('add_folder')); s.page.wait_for_timeout(200); s.tab('home'); s.page.click('text=' + s.t('scan_storage')); s.page.wait_for_timeout(600)
    s.tab('tools'); s.page.click('.tcard >> text=' + s.t('tool_dupes')); s.page.wait_for_timeout(300); s.page.click('text=' + s.t('start_scan')); s.page.wait_for_timeout(600)
    assert s.page.locator('.group').count() >= 2
    clean(s, 'old engine'); s.close()

@case('error_page_on_broken_bundle')
def _():
    s = Session('en', app_js=b'throw new Error("deliberate-break");'); s.open(wait=False); s.page.wait_for_timeout(1500)
    diag = s.page.inner_text('#boot-diag'); assert 'deliberate-break' in diag and 'Stage' in diag and 'WebView/Chrome: 120' in diag and 'Screen: 393x' in diag, diag
    assert s.page.is_visible('#boot'); s.close()

@case('error_page_on_stuck_loading')
def _():
    s = Session('fa', app_js=b';'); s.open(wait=False); s.page.wait_for_timeout(12800)
    diag = s.page.inner_text('#boot-diag'); assert 'Still loading' in diag, diag; s.close()

if __name__ == '__main__':
    only = sys.argv[1] if len(sys.argv) > 1 else None
    for c in CASES:
        if not only or only in c.__name__: c()
    bad = [r for r in RESULTS if not r[1]]
    print('\n%d passed, %d failed' % (len(RESULTS) - len(bad), len(bad)))
    sys.exit(1 if bad else 0)
