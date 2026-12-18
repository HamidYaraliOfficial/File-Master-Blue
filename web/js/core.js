// core.js - state, formatting, bridge RPC, tiny UI kit, operation queue.
import { dict } from './i18n.js';

// ---------------------------------------------------------------- state
const DEFAULTS = {
  lang: '', theme: 'system', accent: 'blue', digits: 'auto', font: 1, motion: true,
  view: 'list', sort: 'name', asc: true, hidden: false, confirmDelete: true, verify: false,
  history: true, vaultAuto: true, searchHist: true, onboarded: false,
  pinned: ['large', 'dupes', 'cleaner', 'archive', 'search', 'vault', 'analyzer', 'hash']
};
export const S = { prefs: Object.assign({}, DEFAULTS), locs: [], favs: [], recents: [], hist: [], snaps: [], rules: [], smart: [], shist: [], index: null, device: null, tab: 'home' };
const KEYS = ['prefs', 'locs', 'favs', 'recents', 'hist', 'snaps', 'rules', 'smart', 'shist'];

function lsGet(k, d) { try { const v = localStorage.getItem('fmb.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
export function save(k) { try { localStorage.setItem('fmb.' + k, JSON.stringify(S[k])); } catch (e) { /* storage full or blocked */ } }

export function loadState() {
  for (const k of KEYS) { const d = k === 'prefs' ? {} : []; S[k] = lsGet(k, d); }
  S.prefs = Object.assign({}, DEFAULTS, S.prefs);
  if (!S.prefs.lang) S.prefs.lang = /^fa/i.test(navigator.language || '') ? 'fa' : 'en';
}

// ---------------------------------------------------------------- i18n + formatting
export function t(k, v) {
  let s = (dict[S.prefs.lang] || dict.en)[k];
  if (s == null) s = dict.en[k];
  if (s == null) { (window.__missing = window.__missing || []).push(k); return k; }
  return v ? s.replace(/\{(\w+)\}/g, (m, n) => (v[n] != null ? v[n] : '')) : s;
}
const FA = '۰۱۲۳۴۵۶۷۸۹';
export const faDigits = () => S.prefs.digits === 'persian' || (S.prefs.digits === 'auto' && S.prefs.lang === 'fa');
export function dg(s) {
  s = String(s);
  if (!faDigits()) return s;
  return s.replace(/[0-9]/g, (d) => FA[d]).replace(/\./g, '٫');
}
export const nf = (n) => dg(Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, S.prefs.lang === 'fa' && faDigits() ? '٬' : ','));
export function fb(n) {
  if (n == null || n < 0) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1024 && i < 4) { v /= 1024; i++; }
  return dg((i === 0 ? v.toFixed(0) : v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : v.toFixed(0))) + ' ' + u[i];
}
export function fd(ms, time) {
  if (!ms) return '—';
  const opt = time ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { year: 'numeric', month: 'short', day: 'numeric' };
  try {
    const loc = S.prefs.lang === 'fa' ? 'fa-IR-u-ca-persian' + (faDigits() ? '' : '-nu-latn') : 'en-GB';
    return new Intl.DateTimeFormat(loc, opt).format(new Date(ms));
  } catch (e) { return dg(new Date(ms).toISOString().slice(0, time ? 16 : 10).replace('T', ' ')); }
}
export const pct = (a, b) => (b > 0 ? Math.min(100, (a * 100) / b) : 0);

// ---------------------------------------------------------------- file classification
const EXT = {
  image: 'jpg jpeg png webp gif bmp tif tiff heic heif svg avif', video: 'mp4 mkv mov avi webm 3gp m4v flv wmv ts mpg mpeg',
  audio: 'mp3 wav aac flac ogg m4a opus wma amr mid', doc: 'pdf txt doc docx xls xlsx ppt pptx rtf odt ods odp csv md epub',
  archive: 'zip rar 7z tar gz tgz bz2 xz', apk: 'apk aab xapk apks', code: 'json xml html htm css js mjs ts py java kt c cpp h cs go rs php sh sql yml yaml ini log gradle'
};
const EXMAP = {};
for (const c in EXT) EXT[c].split(' ').forEach((x) => { EXMAP[x] = c; });
export const TEXTX = 'txt md csv json xml html htm css js mjs ts py java kt c cpp h cs go rs php sh sql yml yaml ini log gradle'.split(' ');
export const extOf = (n) => { const i = n.lastIndexOf('.'); return i > 0 && i < n.length - 1 ? n.slice(i + 1).toLowerCase() : ''; };
export const CATS = ['image', 'video', 'audio', 'doc', 'archive', 'apk', 'code', 'other'];

export function mkEntry(r, loc) {
  const e = { u: r[0], n: r[1], m: r[2], s: r[3], t: r[4], p: r[5], d: r[6] === 1, path: r[7] || r[1], loc };
  e.x = extOf(e.n);
  e.c = e.d ? 'dir' : EXMAP[e.x] || (e.m.startsWith('image/') ? 'image' : e.m.startsWith('video/') ? 'video' : e.m.startsWith('audio/') ? 'audio' : 'other');
  return e;
}
export const isText = (e) => TEXTX.indexOf(e.x) >= 0 || (e.m || '').startsWith('text/');
export const isHidden = (e) => e.n.charAt(0) === '.';
export const catColor = (c) => 'var(--c-' + (c === 'dir' ? 'dir' : c) + ')';

// ---------------------------------------------------------------- DOM helper
function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.appendChild(k.nodeType ? k : document.createTextNode(String(k)));
  }
}
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') { if (typeof v === 'object') Object.assign(el.style, v); else el.style.cssText = v; }
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'disabled') el.disabled = true;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  add(el, kids);
  return el;
}
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

const P = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  file: 'M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM14 2v5h5', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  tools: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', settings: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  back: 'M15 18l-6-6 6-6', fwd: 'M9 18l6-6-6-6', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12l5 5 9-10', plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', copy: 'M9 9h11v11H9zM5 15V4h11', move: 'M4 12h12M12 7l5 5-5 5M20 4v16',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', archive: 'M4 7h16v13H4zM3 4h18v3H3zM10 11h4',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', image: 'M4 5h16v14H4zM8 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4 17l5-5 4 4 3-3 4 4',
  video: 'M3 6h13v12H3zM16 10l5-3v10l-5-3', audio: 'M9 18V6l11-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  doc: 'M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM8 13h8M8 17h8M8 9h3', apk: 'M7 8h10v9a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1zM7 8a5 5 0 0 1 10 0M10 5L9 3M14 5l1-2',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5', clean: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
  chart: 'M12 3v9h9a9 9 0 1 1-9-9zM15 3.5A9 9 0 0 1 20.5 9H15z', trend: 'M3 17l6-6 4 4 8-8M15 7h6v6', hash: 'M5 9h14M5 15h14M10 4L8 20M16 4l-2 16',
  compare: 'M9 3H4v18h5M15 3h5v18h-5M12 2v20', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  sort: 'M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.01', more: 'M12 6v.01M12 12v.01M12 18v.01',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16', play: 'M7 4l13 8-13 8z', warn: 'M12 3l10 18H2zM12 10v5M12 18v.01', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2', pause: 'M8 5v14M16 5v14',
  newfolder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10v6M9 13h6', filter: 'M4 5h16l-6 7v6l-4 2v-8z', up: 'M12 19V5M6 11l6-6 6 6'
};
export function ic(name, size) {
  const s = size || 22;
  if (document.documentElement.dir === 'rtl') { if (name === 'fwd') name = 'back'; else if (name === 'back') name = 'fwd'; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', s); svg.setAttribute('height', s);
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[name] || P.file); svg.appendChild(p);
  return svg;
}
export const catIcon = (c) => ({ dir: 'folder', image: 'image', video: 'video', audio: 'audio', doc: 'doc', archive: 'archive', apk: 'apk', code: 'code' }[c] || 'file');

// lazy thumbnails: only request images that scroll into view
let io = null;
function lazy(img, src) {
  if (!('IntersectionObserver' in window)) { img.src = src; return; }
  if (!io) io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.src = en.target.getAttribute('data-src'); io.unobserve(en.target); } }), { rootMargin: '200px' });
  img.setAttribute('data-src', src); io.observe(img);
}
export const contentUrl = (u) => '/__c/?u=' + encodeURIComponent(u);
export const thumbUrl = (u, s) => '/__t/?u=' + encodeURIComponent(u) + '&s=' + (s || 160);
export function fileIcon(e, cls) {
  const box = h('div', { class: 'ico ' + (cls || ''), style: { background: catColor(e.c) } }, ic(catIcon(e.c), 22));
  if (e.c === 'image' || e.c === 'video') {
    const img = h('img', { alt: '' });
    img.onerror = () => img.remove();
    lazy(img, thumbUrl(e.u, cls === 'big' ? 240 : 96));
    box.appendChild(img);
  }
  return box;
}

// ---------------------------------------------------------------- bridge RPC
let seq = 0;
const pend = {};
export const hasBridge = () => typeof window.FMB !== 'undefined';
export function rpc(op, args, onProgress) {
  const id = 'r' + (++seq);
  const p = new Promise((res, rej) => {
    pend[id] = { res, rej, onProgress };
    try {
      if (!hasBridge()) throw new Error('bridge unavailable');
      window.FMB.call(id, op, JSON.stringify(args || {}));
    } catch (e) { delete pend[id]; rej(e); }
  });
  p.id = id;
  return p;
}
window.__fmbReply = (id, ok, payload) => {
  const p = pend[id]; if (!p) return; delete pend[id];
  let v; try { v = JSON.parse(payload); } catch (e) { v = payload; }
  if (ok) p.res(v); else p.rej(new Error(typeof v === 'string' ? v : (v && v.error) || 'error'));
};
window.__fmbProgress = (id, payload) => {
  const p = pend[id]; if (!p || !p.onProgress) return;
  try { p.onProgress(JSON.parse(payload)); } catch (e) { /* ignore malformed progress */ }
};
export const cancelRpc = (id) => { try { window.FMB.call('c' + (++seq), 'cancel', JSON.stringify({ target: id })); } catch (e) { /* bridge gone */ } };

// ---------------------------------------------------------------- overlays: toast, modal, sheet
export const overlays = [];
export function toast(msg, ms) {
  const old = document.querySelector('.toast'); if (old) old.remove();
  const el = h('div', { class: 'toast' }, h('div', null, msg));
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms || 2800);
}
export function mount(ov, onClose) {
  const o = { el: ov, close(v) { const i = overlays.indexOf(o); if (i >= 0) overlays.splice(i, 1); ov.remove(); if (onClose) onClose(v); } };
  overlays.push(o); document.body.appendChild(ov); return o;
}
export function closeTopOverlay() { const o = overlays[overlays.length - 1]; if (!o) return false; o.close(o.dismiss); return true; }

export function modal(opts) {
  return new Promise((resolve) => {
    let o;
    const acts = (opts.actions || [{ label: t('ok'), kind: 'primary', value: true }]).map((a) => h('button', {
      class: 'btn sm ' + (a.kind || ''), onclick: () => { if (a.onClick && a.onClick() === false) return; o.close(a.value); }
    }, a.label));
    const box = h('div', { class: 'modal' }, h('div', { class: 'mh' }, opts.title || ''), h('div', { class: 'mb' }, opts.body), h('div', { class: 'mf' }, acts));
    const ov = h('div', { class: 'ov mid', onclick: (e) => { if (e.target === ov && opts.dismissable !== false) o.close(opts.dismissValue); } }, box);
    o = mount(ov, resolve); o.dismiss = opts.dismissValue;
  });
}
export const confirmBox = (title, msg, okLabel, danger) => modal({
  title, body: h('div', { class: 'small' }, msg instanceof Node ? msg : String(msg)), dismissValue: false,
  actions: [{ label: t('cancel'), kind: 'ghost', value: false }, { label: okLabel || t('ok'), kind: danger ? 'danger' : 'primary', value: true }]
});
export function promptBox(title, label, value, okLabel) {
  const inp = h('input', { class: 'input', value: value || '', dir: 'auto' });
  return modal({
    title, body: h('label', { class: 'field' }, label ? h('span', null, label) : null, inp), dismissValue: null,
    actions: [{ label: t('cancel'), kind: 'ghost', value: null }, { label: okLabel || t('ok'), kind: 'primary', value: 'ok' }]
  }).then((v) => (v === 'ok' ? inp.value : null));
}
export function sheet(title, items) {
  return new Promise((resolve) => {
    let o;
    const list = items.filter(Boolean).map((it) => h('div', { class: 'row', onclick: () => { o.close(); if (it.onClick) it.onClick(); } },
      h('div', { class: 'ico sm light' }, ic(it.icon || 'file', 18)),
      h('div', { class: 'fill' }, h('div', { class: 'row-t' + (it.danger ? ' dangerc' : '') }, it.label), it.sub ? h('div', { class: 'row-s' }, it.sub) : null),
      it.end || null));
    const box = h('div', { class: 'sheet' }, title ? h('div', { class: 'mh' }, title) : null, h('div', { style: { overflowY: 'auto' } }, list));
    const ov = h('div', { class: 'ov', onclick: (e) => { if (e.target === ov) o.close(); } }, box);
    o = mount(ov, resolve);
  });
}
export function bigSheet(title, body, actions) {
  return new Promise((resolve) => {
    let o;
    const box = h('div', { class: 'sheet' }, h('div', { class: 'mh flex between' }, h('span', null, title),
      h('button', { class: 'hdr-btn', style: { color: 'var(--text2)' }, onclick: () => o.close() }, ic('close'))),
      h('div', { class: 'mb' }, body), actions ? h('div', { class: 'mf' }, actions(() => o.close())) : null);
    const ov = h('div', { class: 'ov', onclick: (e) => { if (e.target === ov) o.close(); } }, box);
    o = mount(ov, resolve);
  });
}

// ---------------------------------------------------------------- operation queue + history
export const Q = { items: [], paused: false, running: null, subs: [] };
const qNotify = () => Q.subs.forEach((f) => { try { f(); } catch (e) { /* subscriber gone */ } });
let jid = 0;
export function enqueue(title, kind, fn) {
  const j = { id: ++jid, title, kind, status: 'queued', progress: 0, msg: '', t0: Date.now(), err: '', rpcId: null, cancelled: false };
  const promise = new Promise((res, rej) => { j.res = res; j.rej = rej; });
  j.fn = fn;
  Q.items.unshift(j); if (Q.items.length > 60) Q.items.length = 60;
  promise.job = j;
  qNotify(); pump();
  return promise;
}
function pump() {
  if (Q.paused || Q.running) return;
  const j = Q.items.slice().reverse().find((x) => x.status === 'queued');
  if (!j) return;
  Q.running = j; j.status = 'running'; j.t0 = Date.now(); qNotify();
  const upd = (p, msg) => { j.progress = p; if (msg != null) j.msg = msg; qNotify(); };
  Promise.resolve().then(() => j.fn(upd, j)).then((r) => { j.status = 'done'; j.progress = 1; j.res(r); }, (e) => {
    if (j.cancelled || (e && e.message === 'cancelled')) j.status = 'cancelled'; else { j.status = 'failed'; j.err = (e && e.message) || String(e); }
    j.rej(e);
  }).then(() => {
    Q.running = null; j.fn = null;
    if (S.prefs.history && j.kind !== 'scan') { S.hist.unshift({ t: Date.now(), title: j.title, kind: j.kind, status: j.status, err: j.err }); S.hist.length = Math.min(S.hist.length, 200); save('hist'); }
    qNotify(); pump();
  });
}
export function cancelJob(j) {
  j.cancelled = true;
  if (j.status === 'queued') { j.status = 'cancelled'; j.rej(new Error('cancelled')); qNotify(); } else if (j.status === 'running' && j.rpcId) cancelRpc(j.rpcId);
}
export const togglePause = () => { Q.paused = !Q.paused; qNotify(); pump(); };
export function mapProg(pr) {
  const p = pr.total > 0 ? pr.done / pr.total : pr.items > 0 ? pr.itemsDone / pr.items : 0;
  return [Math.max(0, Math.min(1, p)), pr.file || ''];
}
// run one bridge call inside a job, wiring progress and cancel
export function jobRpc(job, upd, op, args, map) {
  const p = rpc(op, args, (pr) => { const m = (map || mapProg)(pr); upd(m[0], m[1]); });
  job.rpcId = p.id;
  return p;
}
export const errText = (e) => {
  const m = (e && e.message) || String(e);
  return m === 'cancelled' ? t('cancelled') : m;
};

// ---------------------------------------------------------------- index (scan results)
export function needLocs() { return S.locs.length === 0; }
export function scanAll(job, upd) {
  const files = []; const dirs = []; let done = 0;
  return S.locs.reduce((chain, loc, li) => chain.then(() => jobRpc(job, upd, 'scan', { uri: loc.uri, name: loc.name }, (pr) => {
    if (pr.entries) pr.entries.forEach((r) => { const e = mkEntry(r, li); (e.d ? dirs : files).push(e); });
    return [Math.min(0.95, (li + 0.5) / S.locs.length), t('scanning_n', { n: nf((pr.count || 0) + done) })];
  }).then((r) => { done += r.count; })), Promise.resolve()).then(() => {
    S.index = { files, dirs, at: Date.now(), stale: false };
    snapshot();
    return S.index;
  });
}
export function snapshot() {
  const ix = S.index; if (!ix) return;
  const total = ix.files.reduce((a, f) => a + Math.max(0, f.s), 0);
  const dev = S.device && S.device.volumes && S.device.volumes[0];
  const folders = {};
  ix.files.forEach((f) => { const top = f.path.split('/').slice(0, 2).join('/'); folders[top] = (folders[top] || 0) + Math.max(0, f.s); });
  const top = Object.keys(folders).sort((a, b) => folders[b] - folders[a]).slice(0, 30).map((k) => [k, folders[k]]);
  S.snaps.push({ t: Date.now(), total, count: ix.files.length, used: dev ? dev.total - dev.free : 0, devTotal: dev ? dev.total : 0, top });
  if (S.snaps.length > 120) S.snaps.splice(0, S.snaps.length - 120);
  save('snaps');
}
export function ensureIndex() {
  if (S.index && !S.index.stale) return Promise.resolve(S.index);
  if (needLocs()) return Promise.reject(new Error('no-locations'));
  return enqueue(t('job_scan'), 'scan', (upd, job) => scanAll(job, upd));
}
export const markStale = () => { if (S.index) S.index.stale = true; };
export function dropFromIndex(uris) {
  if (!S.index) return;
  const s = new Set(uris);
  S.index.files = S.index.files.filter((f) => !s.has(f.u));
  S.index.dirs = S.index.dirs.filter((f) => !s.has(f.u));
}

// ---------------------------------------------------------------- navigation hooks (set by main.js)
export const nav = { push: () => {}, pop: () => {}, go: () => {}, refresh: () => {} };

// ---------------------------------------------------------------- misc helpers
export const debounce = (fn, ms) => { let tm; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; };
export function copyText(txt) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt); toast(t('copied')); return; } } catch (e) { /* fall through */ }
  const ta = h('textarea', { style: 'position:fixed;top:0;left:0;opacity:0' }); ta.value = txt; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); toast(t('copied')); } catch (e) { /* ignore */ } ta.remove();
}
export function progressView() {
  const msg = h('div', { class: 'small muted ell' }, ' ');
  const bar = h('i', { style: { width: '0%' } });
  const el = h('div', { class: 'vs8' }, h('div', { class: 'bar' }, bar), msg);
  return { el, set(p, m) { bar.style.width = Math.round(p * 100) + '%'; if (m != null) msg.textContent = m; } };
}
export const empty = (icon, title, sub, action) => h('div', { class: 'empty' }, h('div', { class: 'ico light' }, ic(icon, 30)), h('b', null, title), sub ? h('div', null, sub) : null,
  action ? h('div', { style: { marginTop: '14px' } }, action) : null);
export const btn = (label, onClick, kind, icon) => h('button', { class: 'btn ' + (kind || ''), onclick: onClick }, icon ? ic(icon, 18) : null, label);
export const sw = (on, onChange) => { const el = h('div', { class: 'switch' + (on ? ' on' : ''), onclick: () => { el.classList.toggle('on'); onChange(el.classList.contains('on')); } }, h('i')); return el; };
export const sortFiles = (list, key, asc) => {
  const k = { name: (a, b) => a.n.localeCompare(b.n, undefined, { numeric: true, sensitivity: 'base' }), size: (a, b) => a.s - b.s, date: (a, b) => a.t - b.t, type: (a, b) => (a.x || '').localeCompare(b.x || '') || a.n.localeCompare(b.n) }[key] || (() => 0);
  return list.slice().sort((a, b) => (a.d !== b.d ? (a.d ? -1 : 1) : (asc ? k(a, b) : -k(a, b))));
};

// ---------------------------------------------------------------- charts shared by Home and Analyzer
export function ringSvg(segs, total, track) {
  const R = 70, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 176 176');
  const mk = (color, from, len) => { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', 88); c.setAttribute('cy', 88); c.setAttribute('r', R); c.setAttribute('fill', 'none'); c.setAttribute('stroke', color); c.setAttribute('stroke-width', 16); c.setAttribute('stroke-dasharray', (len * C).toFixed(2) + ' ' + C.toFixed(2)); c.setAttribute('stroke-dashoffset', (-from * C).toFixed(2)); return c; };
  svg.appendChild(mk(track || 'rgba(255,255,255,.16)', 0, 1));
  let at = 0;
  segs.forEach((s) => { const len = total > 0 ? s.v / total : 0; if (len > 0.002) { svg.appendChild(mk(s.color, at, Math.max(0, len - 0.004))); at += len; } });
  return svg;
}
export function categoryTotals(ix) {
  const tot = {}; CATS.forEach((c) => { tot[c] = { n: 0, s: 0 }; });
  ix.files.forEach((f) => { const k = tot[f.c] || tot.other; k.n++; k.s += Math.max(0, f.s); });
  return tot;
}

