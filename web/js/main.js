// main.js - app shell: header, tab stacks, operation bar, back handling, boot sequence.
import { S, save, loadState, t, h, ic, clear, rpc, nav, Q, cancelJob, overlays, closeTopOverlay, modal, hasBridge, toast, fb, dg } from './core.js';
import { homeScreen, filesScreen } from './screens.js';
import { toolsScreen, queueScreen } from './tools.js';
import { settingsScreen, applyPrefs } from './settings.js';
import { addLocation } from './fm.js';

const step = (n) => { if (window.__boot) window.__boot.step(n); };
const tick = () => new Promise((r) => setTimeout(r, 0)); // let the page paint between boot stages
const factories = { home: homeScreen, files: filesScreen, tools: toolsScreen, settings: settingsScreen };
let stacks = {}; let app, hdr, main, foot, opbar, tabbar;

const cur = () => { const st = stacks[S.tab]; return st[st.length - 1]; };

function mountScreen() {
  const sc = cur();
  clear(hdr); clear(main); clear(foot);
  const st = stacks[S.tab];
  hdr.appendChild(st.length > 1 ? h('button', { class: 'hdr-btn', 'aria-label': t('back'), onclick: () => back() }, ic('back', 24)) : h('div', { style: { width: '12px' } }));
  hdr.appendChild(h('div', { class: 'hdr-title ell', dir: 'auto' }, sc.title));
  (sc.actions || []).forEach((a) => hdr.appendChild(h('button', { class: 'hdr-btn', 'aria-label': a.label, onclick: a.onClick }, ic(a.icon, 22))));
  main.style.overflowY = sc.fill ? 'hidden' : 'auto';
  main.appendChild(sc.el);
  if (sc.fill) sc.el.style.height = '100%';
  if (sc.foot) foot.appendChild(sc.foot);
  tabbar.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.getAttribute('data-tab') === S.tab));
  tabbar.style.display = st.length > 1 && !sc.tabRoot ? 'none' : 'flex';
  if (sc.onShow && st.length === 1) sc.onShow();
}
function push(screen) { stacks[S.tab].push(screen); mountScreen(); main.scrollTop = 0; }
function pop() { const st = stacks[S.tab]; if (st.length > 1) { const s = st.pop(); if (s.onLeave) s.onLeave(); mountScreen(); } }
function go(tab) { S.tab = tab; if (!stacks[tab]) stacks[tab] = [factories[tab]()]; mountScreen(); }
function rebuild() { Object.keys(stacks).forEach((k) => stacks[k].forEach((s) => s.onLeave && s.onLeave())); const tab = S.tab; stacks = {}; buildShell(); go(tab); }
nav.push = push; nav.pop = pop; nav.go = go; nav.refresh = rebuild;

let warnedAt = 0;
function back() {
  if (closeTopOverlay()) return 'menu';
  const sc = cur(); if (sc.onBack && sc.onBack()) return 'menu';
  if (stacks[S.tab].length > 1) { pop(); return 'menu'; }
  if (S.tab !== 'home') { go('home'); return 'menu'; }
  if (Q.running && Date.now() - warnedAt > 3000) { warnedAt = Date.now(); toast(t('busy_exit')); return 'busy'; }
  return 'exit';
}
window.__ic = { back };

function updateOpBar() {
  clear(opbar);
  const j = Q.running; const queued = Q.items.filter((x) => x.status === 'queued').length;
  opbar.style.display = j || queued ? 'flex' : 'none';
  if (!j && !queued) return;
  opbar.appendChild(h('div', { class: 'fill', onclick: () => push(queueScreen()) }, h('div', { class: 'small ell' }, j ? j.title + (queued ? '  +' + dg(queued) : '') : t('st_queued')), h('div', { class: 'bar' }, h('i', { style: { width: Math.round((j ? j.progress : 0) * 100) + '%' } }))));
  if (j) opbar.appendChild(h('button', { class: 'hdr-btn', 'aria-label': t('cancel'), onclick: () => cancelJob(j) }, ic('close', 20)));
}

function buildShell() {
  app = document.getElementById('app'); clear(app);
  hdr = h('div', { class: 'hdr' }); main = h('div', { class: 'main' }); foot = h('div', { style: { flex: 'none' } }); opbar = h('div', { class: 'opbar', style: { display: 'none' } });
  tabbar = h('div', { class: 'tabs' }, [['home', 'home', 'home'], ['files', 'folder', 'files'], ['tools', 'tools', 'tools'], ['settings', 'settings', 'settings']].map((x) => h('button', { class: 'tab', 'data-tab': x[0], onclick: () => { if (S.tab === x[0] && stacks[x[0]].length > 1) { while (stacks[x[0]].length > 1) pop(); } else go(x[0]); } }, ic(x[1], 24), t(x[2]))));
  app.appendChild(hdr); app.appendChild(main); app.appendChild(foot); app.appendChild(opbar); app.appendChild(tabbar);
  updateOpBar();
}
Q.subs.push(updateOpBar);

function onboarding() {
  const slides = [['folder', t('ob1_t'), t('ob1_s')], ['shield', t('ob2_t'), t('ob2_s')], ['clean', t('ob3_t'), t('ob3_s')]];
  let i = 0; const body = h('div');
  function draw() {
    clear(body); const s = slides[i];
    body.appendChild(h('div', { class: 'slide' }, h('div', { class: 'ico', style: { background: 'var(--primary)', width: '72px', height: '72px', borderRadius: '22px', margin: '0 auto 14px' } }, ic(s[0], 36)), h('b', { style: { fontSize: '1.1rem' } }, s[1]), h('div', { class: 'small muted', style: { marginTop: '8px', lineHeight: 1.8 } }, s[2])));
    body.appendChild(h('div', { class: 'dots' }, slides.map((x, k) => h('i', { class: k === i ? 'on' : '' }))));
  }
  draw();
  const m = modal({ title: '', body, dismissable: false, actions: [{ label: t('skip'), kind: 'ghost', value: 'skip' }, { label: t('next'), kind: 'primary', value: 'next', onClick: () => { if (i < slides.length - 1) { i++; draw(); return false; } return true; } }] });
  return m.then(() => { S.prefs.onboarded = true; save('prefs'); });
}

async function boot() {
  step('state'); loadState(); applyPrefs(); await tick();
  step('layout'); buildShell(); await tick();
  step('device');
  if (hasBridge()) { try { S.device = await rpc('deviceInfo', {}); } catch (e) { S.device = null; } rpc('vaultAuto', { on: S.prefs.vaultAuto }).catch(() => {}); }
  step('screens'); go('home'); await tick();
  if (window.__boot) window.__boot.done();
  if (!S.prefs.onboarded) { await onboarding(); if (!S.locs.length && hasBridge()) { if (await addLocation()) { go('home'); mountScreen(); } } }
}
window.addEventListener('pagehide', () => { try { Object.keys(S).forEach((k) => { if (['prefs', 'locs', 'favs', 'recents', 'hist', 'snaps', 'rules', 'smart', 'shist'].indexOf(k) >= 0) save(k); }); const sc = cur && stacks[S.tab] ? cur() : null; if (sc && sc.onHide) sc.onHide(); else if (S.prefs.vaultAuto && hasBridge()) rpc('vaultLock', {}).catch(() => {}); } catch (e) { /* shutting down */ } });
window.addEventListener('fmb-resume', () => { if (hasBridge()) rpc('deviceInfo', {}).then((d) => { S.device = d; }).catch(() => {}); });
if (window.matchMedia) { try { window.matchMedia('(prefers-color-scheme: dark)').addListener(() => { if (S.prefs.theme === 'system') applyPrefs(); }); } catch (e) { /* old engine */ } }
boot().catch((e) => { if (window.__boot) window.__boot.fail(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' ') : e); });
