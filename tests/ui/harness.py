"""Shared Playwright harness: serves the built web UI from the virtual origin used by the Android app
(https://appassets.androidplatform.net/) and injects the bridge test double."""
import json, mimetypes, os, subprocess, hashlib
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
WWW = os.path.join(ROOT, 'android/app/src/main/assets/www')
ORIGIN = 'https://appassets.androidplatform.net'
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 FMB-Test'
MOCK = open(os.path.join(os.path.dirname(__file__), 'mock-bridge.js'), encoding='utf-8').read()

def dictionary():
    out = subprocess.check_output(['node', '--input-type=module', '-e',
        "import {dict} from '%s/web/js/i18n.js'; console.log(JSON.stringify(dict))" % ROOT])
    return json.loads(out)
DICT = dictionary()
def T(lang, key, **kw):
    s = DICT[lang][key]
    for k, v in kw.items(): s = s.replace('{%s}' % k, str(v))
    return s

PALETTE = ['#1565D8', '#16A36A', '#7357D8', '#F59E0B', '#DC3545', '#0E9F6E', '#2979FF']
def fake_image(url):
    h = int(hashlib.md5(url.encode()).hexdigest()[:6], 16)
    a, b = PALETTE[h % 7], PALETTE[(h // 7) % 7]
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
           '<stop offset="0" stop-color="%s"/><stop offset="1" stop-color="%s"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/>'
           '<circle cx="%d" cy="110" r="52" fill="rgba(255,255,255,.35)"/><path d="M0 300 L130 170 L230 250 L300 190 L400 280 L400 300Z" fill="rgba(0,0,0,.22)"/></svg>') % (a, b, 90 + h % 220)
    return svg.encode()

SESSIONS = []
def close_all():
    while SESSIONS:
        x = SESSIONS.pop()
        try: x.close()
        except Exception: pass

class Session:
    def __init__(self, lang='fa', w=393, h=851, dark=False, init_scripts=(), app_js=None, seed_prefs=True, dpr=2.625, extra_prefs=None):
        self.lang, self.w, self.h = lang, w, h; self.closed = False; SESSIONS.append(self)
        self.external = []; self.errors = []; self.console = []; self.app_js = app_js
        self.pw = sync_playwright().start()
        self.browser = self.pw.chromium.launch()
        self.ctx = self.browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=True, has_touch=True, user_agent=UA,
                                            color_scheme='dark' if dark else 'light', locale='fa-IR' if lang == 'fa' else 'en-US')
        prefs = {'lang': lang, 'onboarded': True}; prefs.update(extra_prefs or {})
        if seed_prefs:
            self.ctx.add_init_script("try{ if(!localStorage.getItem('fmb.prefs')) localStorage.setItem('fmb.prefs', %s) }catch(e){}" % json.dumps(json.dumps(prefs)))
        for s in init_scripts: self.ctx.add_init_script(s)
        self.ctx.add_init_script(MOCK)
        self.page = self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: self.console.append(m.text) if m.type == 'error' else None)
        self.ctx.route('**/*', self._route)

    def _route(self, route):
        url = route.request.url
        if not url.startswith(ORIGIN):
            self.external.append(url); return route.abort()
        path = url[len(ORIGIN):].split('?')[0]
        if path.startswith('/__'):
            return route.fulfill(status=200, content_type='image/svg+xml', body=fake_image(url))
        if path in ('', '/'): path = '/index.html'
        if path == '/app.js' and self.app_js is not None:
            return route.fulfill(status=200, content_type='application/javascript', body=self.app_js)
        f = os.path.join(WWW, path.lstrip('/'))
        if not os.path.isfile(f): return route.fulfill(status=404, body='')
        ctype = mimetypes.guess_type(f)[0] or 'application/octet-stream'
        if f.endswith('.woff2'): ctype = 'font/woff2'
        return route.fulfill(status=200, content_type=ctype, body=open(f, 'rb').read())

    def open(self, wait=True):
        self.page.goto(ORIGIN + '/')
        if wait: self.page.wait_for_selector('#boot', state='detached', timeout=8000)
        self.page.wait_for_timeout(150)
        return self.page

    def t(self, key, **kw): return T(self.lang, key, **kw)
    def tab(self, name): self.page.click('.tab[data-tab=%s]' % name); self.page.wait_for_timeout(120)
    def back(self): r = self.page.evaluate('window.__ic.back()'); self.page.wait_for_timeout(120); return r
    def bridge_ops(self): return [x[0] for x in self.page.evaluate('window.__bridgeLog')]
    def toast(self): 
        el = self.page.query_selector('.toast'); return el.inner_text() if el else ''
    def close(self):
        if self.closed: return
        self.closed = True
        if self in SESSIONS: SESSIONS.remove(self)
        self.ctx.close(); self.browser.close(); self.pw.stop()
