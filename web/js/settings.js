// settings.js - Settings, language, privacy policy, limitations, about, diagnostics.
import { S, save, t, h, ic, clear, rpc, toast, modal, confirmBox, sheet, bigSheet, sw, nav, btn, errText, fd, nf, dg, copyText, hasBridge } from './core.js';
import { addLocation, removeLocation } from './fm.js';

export const VERSION = '1.0.0';
export const applyPrefs = () => {
  const r = document.documentElement; const p = S.prefs;
  r.lang = p.lang; r.dir = p.lang === 'fa' ? 'rtl' : 'ltr';
  const dark = p.theme === 'dark' || (p.theme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  r.setAttribute('data-theme', dark ? 'dark' : 'light'); r.setAttribute('data-accent', p.accent); r.setAttribute('data-motion', p.motion ? 'on' : 'off');
  r.style.setProperty('--fz', Math.round(15 * p.font * 10) / 10 + 'px');
};
const setPref = (k, v, rebuild) => { S.prefs[k] = v; save('prefs'); applyPrefs(); if (rebuild) nav.refresh(); };
function diagnostics() {
  const d = S.device || {};
  return ['File Master Blue ' + VERSION, 'Android ' + (d.release || '?') + ' (API ' + (d.sdk || '?') + ')', 'Device: ' + (d.model || '?'), 'WebView: ' + (d.webview || navigator.userAgent), 'Screen: ' + innerWidth + 'x' + innerHeight + '@' + (devicePixelRatio || 1), 'Lang: ' + S.prefs.lang, 'Locations: ' + S.locs.length, 'Indexed files: ' + (S.index ? S.index.files.length : 0)].join('\n');
}
function textScreen(title, paragraphs) {
  const el = h('div', { class: 'pad vs12' }, paragraphs.map((p) => (p[0] === '#' ? h('div', { class: 'sec' }, p.slice(1)) : h('div', { class: 'card flat small', style: { lineHeight: 1.8 } }, p))));
  return { title, el };
}
export function privacyScreen() { return textScreen(t('privacy_policy'), t('privacy_text').split('\n\n')); }
export function limitsScreen() { return textScreen(t('limits'), t('limits_text').split('\n\n')); }
export function aboutScreen() {
  const el = h('div', { class: 'pad vs12', style: { textAlign: 'center' } },
    h('div', { class: 'ico', style: { background: 'var(--primary)', width: '84px', height: '84px', borderRadius: '24px', margin: '10px auto' } }, ic('folder', 44)),
    h('h2', { style: { margin: '4px 0' } }, 'File Master Blue'), h('div', { class: 'muted' }, t('app_fa_name') + ' · ' + t('tagline')),
    h('div', { class: 'card flat' }, [[t('version'), VERSION + ' (10000)'], [t('package'), 'com.hamidyarali.filemasterblue'], [t('developers'), t('devs_names')], [t('license'), 'MIT · Vazirmatn OFL 1.1']].map((r) => h('div', { class: 'kv' }, h('span', null, r[0]), h('span', { dir: 'auto' }, r[1])))),
    h('div', { class: 'small muted' }, t('about_note')));
  return { title: t('about'), el };
}
export function settingsScreen() {
  const el = h('div', { class: 'pad vs12' });
  const segOf = (opts, cur, fn) => h('div', { class: 'seg' }, opts.map((o) => h('button', { class: String(cur) === String(o[0]) ? 'on' : '', onclick: () => fn(o[0]) }, o[1])));
  const sec = (title, ...kids) => { el.appendChild(h('div', { class: 'sec' }, title)); el.appendChild(h('div', { class: 'card vs12' }, kids)); };
  const sline = (label, on, fn, sub) => h('div', { class: 'flex between' }, h('div', { class: 'fill' }, h('div', { class: 'small' }, label), sub ? h('div', { class: 'tiny muted' }, sub) : null), sw(on, fn));
  const lab = (l, c) => h('div', null, h('div', { class: 'small muted', style: { marginBottom: '4px' } }, l), c);
  function draw() {
    clear(el); const p = S.prefs;
    sec(t('language'), segOf([['fa', 'فارسی'], ['en', 'English']], p.lang, (v) => setPref('lang', v, true)), lab(t('digits'), segOf([['auto', t('digits_auto')], ['latin', '123'], ['persian', '۱۲۳']], p.digits, (v) => setPref('digits', v, true))));
    sec(t('appearance'), lab(t('theme'), segOf([['system', t('th_system')], ['light', t('th_light')], ['dark', t('th_dark')]], p.theme, (v) => { setPref('theme', v); draw(); })),
      lab(t('accent'), h('div', { class: 'flex hs12' }, [['blue', '#1565D8'], ['sky', '#0277BD'], ['indigo', '#3949AB'], ['ocean', '#00838F']].map((a) => h('button', { style: { width: '38px', height: '38px', borderRadius: '50%', background: a[1], border: p.accent === a[0] ? '3px solid var(--text)' : '3px solid transparent' }, 'aria-label': a[0], onclick: () => { setPref('accent', a[0]); draw(); } })))),
      lab(t('font_size'), segOf([[0.9, 'A−'], [1, 'A'], [1.15, 'A+'], [1.3, 'A++']], p.font, (v) => { setPref('font', v); draw(); })), sline(t('animations'), p.motion, (v) => setPref('motion', v)));
    sec(t('file_mgmt'), lab(t('default_view'), segOf([['list', t('v_list')], ['grid', t('v_grid')], ['compact', t('v_compact')], ['detailed', t('v_detailed')]], p.view, (v) => { setPref('view', v); draw(); })),
      sline(t('show_hidden'), p.hidden, (v) => setPref('hidden', v)), sline(t('verify_copies'), p.verify, (v) => setPref('verify', v), t('verify_copies_s')));
    el.appendChild(h('div', { class: 'sec' }, t('locations')));
    el.appendChild(h('div', { class: 'rows' }, S.locs.map((l, i) => h('div', { class: 'row' }, h('div', { class: 'ico sm light' }, ic('folder', 18)), h('div', { class: 'fill row-t small ell', dir: 'auto' }, l.name), h('button', { class: 'hdr-btn', style: { color: 'var(--danger)' }, onclick: async () => { if (await removeLocation(i)) draw(); } }, ic('trash', 18)))).concat([h('div', { class: 'row', onclick: async () => { if (await addLocation()) draw(); } }, h('div', { class: 'ico sm light' }, ic('plus', 18)), h('div', { class: 'fill row-t small' }, t('add_folder')))])));
    sec(t('privacy_sec'), sline(t('vault_autolock'), p.vaultAuto, (v) => { setPref('vaultAuto', v); rpc('vaultAuto', { on: v }).catch(() => {}); }), sline(t('keep_history'), p.history, (v) => setPref('history', v), t('keep_history_s')), sline(t('keep_search_hist'), p.searchHist, (v) => { setPref('searchHist', v); }),
      h('div', { class: 'flex hs8 wrap' }, btn(t('clear_history'), async () => { S.hist = []; S.recents = []; S.shist = []; save('hist'); save('recents'); save('shist'); toast(t('cleared')); }, 'ghost sm', 'trash'), btn(t('clear_favs'), async () => { if (await confirmBox(t('clear_favs'), t('clear_favs_q'), t('clear'), true)) { S.favs = []; save('favs'); toast(t('cleared')); } }, 'ghost sm', 'star')));
    el.appendChild(h('div', { class: 'sec' }, t('general')));
    el.appendChild(h('div', { class: 'rows' }, [['shield', t('privacy_policy'), () => nav.push(privacyScreen())], ['info', t('limits'), () => nav.push(limitsScreen())], ['warn', t('report_problem'), reportSheet], ['star', t('about'), () => nav.push(aboutScreen())]].map((r) => h('div', { class: 'row', onclick: r[2] }, h('div', { class: 'ico sm light' }, ic(r[0], 18)), h('div', { class: 'fill row-t small' }, r[1]), ic('fwd', 18)))));
    el.appendChild(h('div', { class: 'tiny muted', style: { textAlign: 'center', padding: '16px 0' } }, 'File Master Blue ' + dg(VERSION) + ' · ' + t('devs_names')));
  }
  function reportSheet() {
    const txt = diagnostics();
    bigSheet(t('report_problem'), h('div', { class: 'vs12' }, h('div', { class: 'small' }, t('report_text')), h('pre', { class: 'card flat ltr small', style: { whiteSpace: 'pre-wrap', fontFamily: 'monospace' } }, txt)), (close) => [btn(t('copy'), () => copyText(txt), 'ghost'), btn(t('share'), () => { rpc('shareText', { text: txt }).catch((e) => toast(errText(e))); close(); }, 'primary')]);
  }
  draw();
  return { title: t('settings'), tab: 'settings', tabRoot: true, el, onShow: draw };
}
