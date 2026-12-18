// screens.js - Home, Files (explorer), Preview, Search.
import { S, save, t, h, ic, clear, rpc, toast, sheet, bigSheet, modal, confirmBox, enqueue, jobRpc, scanAll, ensureIndex, mkEntry, fb, fd, nf, dg, pct, fileIcon, catIcon, catColor, CATS, extOf, isText, isHidden, contentUrl, thumbUrl, sortFiles, empty, btn, errText, nav, debounce, copyText, markStale, needLocs, sw, ringSvg, categoryTotals } from './core.js';
import { hooks, addLocation, removeLocation, fileList, selBar, fileActions, isFav, toggleFav, addRecent, openWith, shareItems, doDelete } from './fm.js';
import { TOOLS, toolSheetEdit, emptyDirs, tempFiles } from './tools.js';

// ---------------------------------------------------------------- tiny syntax highlighter (viewer only)
const KW = {
  js: 'function const let var return if else for while do class new import export from default async await try catch finally throw switch case break continue typeof instanceof this null true false undefined of in extends static',
  py: 'def class return if elif else for while import from as with try except finally raise lambda None True False pass in not and or is yield global async await',
  java: 'public private protected class interface enum static final void int long double float boolean char byte short new return if else for while do try catch finally throw throws import package extends implements null true false this super abstract synchronized switch case break continue fun val var when object override',
  c: 'int long double float char void unsigned signed struct union enum static const extern typedef sizeof return if else for while do switch case break continue goto include define null true false class public private namespace using template new delete',
  sh: 'if then else elif fi for while do done case esac function in echo export local return exit', sql: 'select from where insert into values update set delete create table drop alter join left right inner outer on group by order having limit and or not null as distinct union', json: 'true false null'
};
const LANG = { js: 'js', mjs: 'js', ts: 'js', json: 'json', py: 'py', java: 'java', kt: 'java', gradle: 'java', c: 'c', cpp: 'c', h: 'c', cs: 'c', go: 'c', rs: 'c', php: 'c', sh: 'sh', sql: 'sql', yml: 'sh', yaml: 'sh', ini: 'sh' };
function hlLine(line, lang) {
  const kw = new Set((KW[lang] || '').split(' '));
  const hash = lang === 'py' || lang === 'sh';
  const re = hash ? /(#.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g : /(\/\/.*|\/\*.*?\*\/|--.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  const out = []; let last = 0, m;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    if (m[1]) out.push(h('span', { class: 'c' }, m[1])); else if (m[2]) out.push(h('span', { class: 's' }, m[2])); else if (m[3]) out.push(h('span', { class: 'n' }, m[3]));
    else if (kw.has(m[4]) || kw.has(m[4].toLowerCase()) && lang === 'sql') out.push(h('span', { class: 'k' }, m[4])); else out.push(m[4]);
    last = re.lastIndex;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}
function parseCsv(s) {
  const first = s.split('\n')[0] || '';
  const d = [',', ';', '\t'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length && rows.length < 501; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === d) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

// ---------------------------------------------------------------- Preview
export function previewScreen(e, siblings) {
  addRecent(e);
  const el = h('div', { class: 'pad vs12' });
  const ctx = { onChanged() { nav.pop(); } };
  const state = { fs: 13, q: '' };
  const view = h('div');
  const info = h('div', { class: 'card flat' });
  function infoRows() {
    clear(info);
    [[t('name'), e.n], [t('path'), e.path || e.n], [t('size'), fb(e.s)], [t('modified'), fd(e.t, true)], [t('type'), (e.x || '—').toUpperCase() + (e.m ? ' · ' + e.m : '')]].forEach((r) => info.appendChild(h('div', { class: 'kv' }, h('span', null, r[0]), h('span', { dir: 'auto' }, r[1]))));
  }
  infoRows();
  const acts = h('div', { class: 'flex wrap', style: { margin: '-4px' } },
    [[t('open_with'), 'play', () => openWith(e)], [t('share'), 'share', () => shareItems([e])], [isFav(e) ? t('unfavorite') : t('favorite'), 'star', (ev) => { toggleFav(e); }], [t('checksum'), 'hash', () => hooks.hash(e)], [t('delete'), 'trash', () => doDelete([e], ctx)]]
      .map((a) => h('button', { class: 'btn sm' + (a[1] === 'trash' ? ' danger' : ''), style: { margin: '4px' }, onclick: a[2] }, ic(a[1], 16), a[0])));
  const sibs = (siblings || []).filter((s) => s.c === e.c && !s.d);
  const idx = sibs.findIndex((s) => s.u === e.u);
  const navRow = sibs.length > 1 && (e.c === 'image' || e.c === 'video' || e.c === 'audio') ? h('div', { class: 'flex between' },
    btn(t('prev'), () => { nav.pop(); nav.push(previewScreen(sibs[(idx - 1 + sibs.length) % sibs.length], siblings)); }, 'sm', 'back'),
    h('span', { class: 'small muted' }, dg((idx + 1) + ' / ' + sibs.length)),
    btn(t('next'), () => { nav.pop(); nav.push(previewScreen(sibs[(idx + 1) % sibs.length], siblings)); }, 'sm', 'fwd')) : null;

  async function showText() {
    view.appendChild(h('div', { class: 'spinner' }));
    try {
      const r = await rpc('text', { uri: e.u, max: 524288 });
      clear(view);
      if (r.binary) { view.appendChild(h('div', { class: 'banner warn' }, ic('warn', 20), t('binary_file'))); return; }
      let text = r.text;
      if (e.x === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch (x) { /* keep raw */ } }
      if (r.truncated) view.appendChild(h('div', { class: 'banner warn small' }, ic('warn', 18), t('text_truncated')));
      if (r.enc !== 'UTF-8') view.appendChild(h('div', { class: 'small muted' }, t('encoding') + ': ' + r.enc));
      const holder = h('div');
      if (e.x === 'csv') {
        const rows = parseCsv(text);
        view.appendChild(h('div', { style: { overflow: 'auto', maxHeight: '60vh', background: 'var(--surface)', borderRadius: '12px' } }, h('table', { class: 't' }, rows.map((r2, i) => h('tr', null, r2.map((c) => h(i === 0 ? 'th' : 'td', { dir: 'auto' }, c)))))));
        return;
      }
      const tools = h('div', { class: 'flex hs8' }, h('div', { class: 'inline-in' }, ic('search', 18), h('input', { placeholder: t('find_in_file'), dir: 'auto', oninput: debounce((ev) => { state.q = ev.target.value; draw(); }, 200) })),
        h('button', { class: 'btn sm', onclick: () => { state.fs = Math.max(9, state.fs - 1); holder.style.fontSize = state.fs + 'px'; } }, 'A−'), h('button', { class: 'btn sm', onclick: () => { state.fs = Math.min(24, state.fs + 1); holder.style.fontSize = state.fs + 'px'; } }, 'A+'));
      const cnt = h('div', { class: 'tiny muted' });
      view.appendChild(tools); view.appendChild(cnt); view.appendChild(holder);
      const lang = LANG[e.x]; const lines = text.split('\n'); let limit = 400;
      function draw() {
        clear(holder); holder.style.fontSize = state.fs + 'px';
        const q = state.q.toLowerCase(); let hits = 0;
        const code = h('div', { class: 'code' });
        const shown = lines.slice(0, limit);
        shown.forEach((ln, i) => {
          let content;
          if (q && ln.toLowerCase().indexOf(q) >= 0) {
            hits++; const parts = []; let p = 0, lo = ln.toLowerCase(), k;
            while ((k = lo.indexOf(q, p)) >= 0) { parts.push(ln.slice(p, k)); parts.push(h('mark', null, ln.slice(k, k + q.length))); p = k + q.length; }
            parts.push(ln.slice(p)); content = parts;
          } else content = lang ? hlLine(ln, lang) : ln;
          code.appendChild(h('div', { class: 'ln' }, h('span', { class: 'no' }, dg(i + 1)), h('span', { class: 'tx', dir: lang ? 'ltr' : 'auto' }, content)));
        });
        holder.appendChild(code);
        if (lines.length > limit) holder.appendChild(btn(t('show_more', { n: nf(lines.length - limit) }), () => { limit += 800; draw(); }, 'ghost more'));
        cnt.textContent = q ? t('matches', { n: nf(hits) }) : t('lines_n', { n: nf(lines.length) });
      }
      draw();
    } catch (x) { clear(view); view.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), errText(x))); }
  }

  async function showPdf() {
    try {
      const r = await rpc('pdfInfo', { uri: e.u });
      view.appendChild(h('div', { class: 'small muted' }, t('pages_n', { n: nf(r.pages) })));
      const n = Math.min(r.pages, 60);
      const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.src = en.target.getAttribute('data-src'); io.unobserve(en.target); } }), { rootMargin: '300px' }) : null;
      for (let i = 0; i < n; i++) {
        const img = h('img', { class: 'pdfpg', alt: '', style: { minHeight: '240px' } });
        const src = '/__p/?u=' + encodeURIComponent(e.u) + '&n=' + i + '&w=900';
        if (io) { img.setAttribute('data-src', src); io.observe(img); } else img.src = src;
        view.appendChild(img);
      }
      if (r.pages > n) view.appendChild(h('div', { class: 'small muted' }, t('pdf_more')));
    } catch (x) { view.appendChild(h('div', { class: 'banner warn' }, ic('warn', 20), t('no_preview'))); }
  }

  if (e.c === 'image') view.appendChild(h('img', { class: 'media', alt: e.n, src: contentUrl(e.u) }));
  else if (e.c === 'video') view.appendChild(h('video', { class: 'media', controls: true, playsinline: true, preload: 'metadata', src: contentUrl(e.u) }));
  else if (e.c === 'audio') view.appendChild(h('div', { class: 'card flat vs12', style: { textAlign: 'center' } }, h('div', { class: 'ico', style: { background: catColor('audio'), margin: '0 auto', width: '72px', height: '72px', borderRadius: '22px' } }, ic('audio', 34)), h('audio', { controls: true, src: contentUrl(e.u), style: { width: '100%' } })));
  else if (e.x === 'pdf') showPdf();
  else if (isText(e)) showText();
  else if (e.x === 'apk') {
    const box = h('div', { class: 'card flat vs8' }, btn(t('apk_analyze'), async () => {
      try { const r = await rpc('apkInfo', { uri: e.u }); clear(box); [[t('app_name'), r.label], [t('package'), r.package], [t('version'), r.version + ' (' + r.versionCode + ')'], [t('permissions'), nf(r.permissions)], ['SHA-256 ' + t('cert'), r.cert || '—']].forEach((k) => box.appendChild(h('div', { class: 'kv' }, h('span', null, k[0]), h('span', { class: 'ltr' }, k[1])))); } catch (x) { toast(errText(x)); }
    }, 'primary', 'apk'), h('div', { class: 'tiny muted' }, t('apk_note')));
    view.appendChild(box);
  } else if (e.x === 'zip') view.appendChild(h('div', { class: 'card flat' }, btn(t('view_contents'), () => hooks.extract(e), 'primary', 'archive')));
  else view.appendChild(h('div', { class: 'banner' }, ic('info', 20), t('no_preview')));

  if (navRow) el.appendChild(navRow);
  el.appendChild(view); el.appendChild(acts); el.appendChild(info);
  return { title: e.n, el, actions: [{ icon: 'share', label: t('share'), onClick: () => shareItems([e]) }] };
}
hooks.preview = previewScreen;

// ---------------------------------------------------------------- Files
export function filesScreen() {
  const root = h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } });
  let cur = null, trail = [], items = [], sel = new Set(), filter = '', loading = false, err = '', list = null, selB = null;
  const ctx = { onChanged(favOnly) { if (favOnly && cur) { render(); return; } if (cur) load(); else render(); } };

  async function load() {
    loading = true; err = ''; render();
    try { items = (await rpc('list', { uri: cur.uri })).map((r) => mkEntry(r, 0)); sel.clear(); } catch (x) { err = errText(x); items = []; }
    loading = false; render();
  }
  function enter(dir, reset) {
    if (reset) trail = []; trail.push({ uri: dir.u || dir.uri, name: dir.n || dir.name });
    cur = trail[trail.length - 1]; filter = ''; sel.clear(); load();
  }
  const visible = () => sortFiles(items.filter((e) => (S.prefs.hidden || !isHidden(e)) && (!filter || e.n.toLowerCase().indexOf(filter.toLowerCase()) >= 0)), S.prefs.sort, S.prefs.asc);
  function openEntry(e) { if (e.d) enter(e); else nav.push(previewScreen(e, visible())); }

  function rootView() {
    const box = h('div', { class: 'pad vs12', style: { overflowY: 'auto', flex: 1 } });
    if (!S.locs.length) {
      box.appendChild(empty('folder', t('no_locs_title'), t('no_locs_sub'), btn(t('add_folder'), async () => { if (await addLocation()) render(); }, 'primary', 'plus')));
      box.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('saf_help')));
      return box;
    }
    box.appendChild(h('div', { class: 'sec' }, t('locations')));
    box.appendChild(h('div', { class: 'rows' }, S.locs.map((l, i) => h('div', { class: 'row', onclick: () => enter({ uri: l.uri, name: l.name }, true) },
      h('div', { class: 'ico', style: { background: 'var(--c-dir)' } }, ic('folder')), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, l.name), h('div', { class: 'row-s' }, t('tap_to_open'))),
      h('button', { class: 'hdr-btn', style: { color: 'var(--text2)' }, onclick: async (ev) => { ev.stopPropagation(); if (await removeLocation(i)) render(); } }, ic('trash', 18))))));
    box.appendChild(btn(t('add_folder'), async () => { if (await addLocation()) render(); }, 'ghost block', 'plus'));
    if (S.favs.length) {
      box.appendChild(h('div', { class: 'sec' }, t('favorites')));
      box.appendChild(h('div', { class: 'rows' }, S.favs.map((f) => h('div', { class: 'row', onclick: () => (f.d ? enter({ uri: f.u, name: f.n }, true) : nav.push(previewScreen(f, []))) }, fileIcon(f), h('div', { class: 'fill' }, h('div', { class: 'row-t ell', dir: 'auto' }, f.n), h('div', { class: 'row-s ell ltr' }, f.path))))));
    }
    box.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('saf_help')));
    return box;
  }

  function sortSheet() {
    const opts = [['name', t('sort_name')], ['size', t('sort_size')], ['date', t('sort_date')], ['type', t('sort_type')]];
    sheet(t('sort_by'), opts.map((o) => ({ icon: 'sort', label: o[1] + (S.prefs.sort === o[0] ? (S.prefs.asc ? '  ↑' : '  ↓') : ''), onClick: () => { if (S.prefs.sort === o[0]) S.prefs.asc = !S.prefs.asc; else { S.prefs.sort = o[0]; S.prefs.asc = true; } save('prefs'); render(); } })));
  }
  function viewSheet() {
    sheet(t('view_mode'), [['list', 'list', t('v_list')], ['grid', 'grid', t('v_grid')], ['compact', 'list', t('v_compact')], ['detailed', 'doc', t('v_detailed')]].map((v) => ({ icon: v[1], label: v[2] + (S.prefs.view === v[0] ? '  ✓' : ''), onClick: () => { S.prefs.view = v[0]; save('prefs'); render(); } })));
  }

  function render() {
    clear(root);
    if (!cur) { root.appendChild(rootView()); return; }
    const bc = h('div', { class: 'bc' }, trail.map((tr, i) => [i ? h('span', null, '›') : null, h('button', { onclick: () => { trail.length = i + 1; cur = trail[i]; sel.clear(); load(); } }, tr.name)]));
    root.appendChild(bc); bc.scrollLeft = 99999;
    const n = sel.size;
    const tb = h('div', { class: 'toolbar hs4' });
    if (n) {
      tb.appendChild(h('button', { class: 'tb', onclick: () => { sel.clear(); render(); } }, ic('close', 20)));
      tb.appendChild(h('div', { class: 'fill bold' }, t('n_selected', { n: nf(n) })));
      tb.appendChild(h('button', { class: 'tb', onclick: () => { visible().forEach((e) => sel.add(e.u)); render(); } }, ic('check', 20)));
    } else {
      tb.appendChild(h('div', { class: 'inline-in' }, ic('search', 18), h('input', { value: filter, dir: 'auto', placeholder: t('filter_here'), oninput: debounce((ev) => { filter = ev.target.value; renderList(); }, 150) })));
      tb.appendChild(h('button', { class: 'tb', onclick: viewSheet }, ic(S.prefs.view === 'grid' ? 'grid' : 'list', 20)));
      tb.appendChild(h('button', { class: 'tb', onclick: sortSheet }, ic('sort', 20)));
      tb.appendChild(h('button', { class: 'tb', onclick: async () => { const { promptBox } = await import('./core.js'); const nm = await promptBox(t('new_folder'), t('name'), ''); if (!nm) return; try { await rpc('mkdir', { parent: cur.uri, name: nm }); markStale(); load(); } catch (x) { toast(errText(x)); } } }, ic('newfolder', 20)));
      tb.appendChild(h('button', { class: 'tb', onclick: load }, ic('clock', 20)));
    }
    root.appendChild(tb);
    const body = h('div', { style: { flex: 1, overflowY: 'auto', padding: '12px' } });
    root.appendChild(body);
    selB = selBar(sel, () => items.filter((e) => sel.has(e.u)), ctx);
    root.appendChild(selB.el);
    list = { body };
    renderList();
  }
  function renderList() {
    const { body } = list; clear(body);
    if (loading) { body.appendChild(h('div', { class: 'spinner', style: { marginTop: '40px' } })); return; }
    if (err) { body.appendChild(empty('warn', t('error_title'), err, btn(t('retry'), load, 'primary'))); return; }
    const v = visible();
    if (!v.length) { body.appendChild(empty('folder', filter ? t('no_results') : t('folder_empty'))); return; }
    const fl = fileList({ items: v, view: S.prefs.view, sel, onOpen: openEntry, onSel: () => { render(); } });
    body.appendChild(fl.el); selB.sync();
  }
  render();
  return {
    title: t('files'), tab: 'files', el: root, fill: true, tabRoot: true,
    actions: [{ icon: 'search', label: t('search'), onClick: () => nav.push(searchScreen()) }],
    onBack() { if (sel.size) { sel.clear(); render(); return true; } if (trail.length > 1) { trail.pop(); cur = trail[trail.length - 1]; load(); return true; } if (cur) { cur = null; trail = []; render(); return true; } return false; },
    onShow() { if (!cur) render(); }
  };
}

// ---------------------------------------------------------------- Search
export function searchScreen(preset) {
  const el = h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } });
  const f = Object.assign({ q: '', cat: 'all', size: 'any', date: 'any', ext: '', min: '', max: '', loc: 'all', dirs: false, adv: false }, preset || {});
  const sel = new Set(); let results = [];
  const body = h('div', { style: { flex: 1, overflowY: 'auto', padding: '12px' } });
  let selB;
  const ctx = { onChanged() { run(); } };
  const SIZES = { any: [0, Infinity], small: [0, 1 << 20], mid: [1 << 20, 100 << 20], big: [100 << 20, Infinity], huge: [1 << 30, Infinity] };
  const DAYS = { any: 0, today: 1, week: 7, month: 30, quarter: 90 };
  function match(e) {
    if (!f.dirs && e.d) return false; if (f.dirs && !e.d && f.cat === 'dir') return false;
    if (!S.prefs.hidden && isHidden(e)) return false;
    if (f.cat !== 'all' && e.c !== f.cat) return false;
    let [mn, mx] = SIZES[f.size]; if (f.min !== '') mn = Math.max(mn, +f.min * 1048576); if (f.max !== '') mx = Math.min(mx, +f.max * 1048576);
    if (!e.d && (e.s < mn || e.s > mx)) return false;
    if (f.date !== 'any' && e.t < Date.now() - DAYS[f.date] * 86400000) return false;
    if (f.ext && f.ext.toLowerCase().replace(/^\./, '').split(/[ ,]+/).indexOf(e.x) < 0) return false;
    if (f.loc !== 'all' && e.loc !== +f.loc) return false;
    const q = f.q.trim().toLowerCase();
    if (q) { const hay = e.path.toLowerCase(); return q.split(/\s+/).every((w) => hay.indexOf(w) >= 0); }
    return true;
  }
  function run() {
    clear(body);
    if (!S.index || S.index.stale) {
      body.appendChild(empty('search', t('need_scan_title'), t('need_scan_sub'), btn(t('scan_now'), async () => { try { await ensureIndex(); run(); } catch (x) { toast(x.message === 'no-locations' ? t('no_locs_title') : errText(x)); } }, 'primary', 'search')));
      return;
    }
    const all = S.index.files.concat(f.dirs ? S.index.dirs : []);
    results = all.filter(match); const total = results.length;
    results = sortFiles(results, f.q ? 'name' : 'date', f.q ? true : false).slice(0, 2000); sel.clear();
    body.appendChild(h('div', { class: 'small muted', style: { margin: '0 2px 8px' } }, t('results_n', { n: nf(total) }) + (total > 2000 ? ' · ' + t('showing_first', { n: nf(2000) }) : '')));
    if (!results.length) { body.appendChild(empty('search', t('no_results'))); return; }
    const fl = fileList({ items: results, view: S.prefs.view === 'grid' ? 'grid' : 'list', sel, showPath: true, onOpen: (e) => (e.d ? toast(e.path) : nav.push(previewScreen(e, results))), onSel: () => { selB.sync(); } });
    body.appendChild(fl.el); selB.sync();
  }
  const chip = (lab, on, fn) => h('button', { class: 'chip' + (on ? ' on' : ''), onclick: fn }, lab);
  const filt = h('div', { class: 'vs8', style: { padding: '10px 12px 0', background: 'var(--surface)', borderBottom: '1px solid var(--line)' } });
  function drawFilters() {
    clear(filt);
    const inp = h('input', { value: f.q, placeholder: t('search_ph'), dir: 'auto', oninput: debounce((ev) => { f.q = ev.target.value; run(); }, 220), onchange: (ev) => { if (S.prefs.searchHist && ev.target.value.trim()) { S.shist = [ev.target.value.trim()].concat(S.shist.filter((x) => x !== ev.target.value.trim())).slice(0, 8); save('shist'); } } });
    filt.appendChild(h('div', { class: 'flex hs8' }, h('div', { class: 'inline-in' }, ic('search', 18), inp), h('button', { class: 'tb' + (f.adv ? ' on' : ''), style: { width: '40px', height: '40px', borderRadius: '50%' }, onclick: () => { f.adv = !f.adv; drawFilters(); } }, ic('filter', 20))));
    filt.appendChild(h('div', { class: 'chips', style: { flexWrap: 'nowrap', overflowX: 'auto' } }, ['all', 'image', 'video', 'audio', 'doc', 'archive', 'apk', 'code'].map((c) => chip(t('cat_' + c), f.cat === c, () => { f.cat = c; drawFilters(); run(); }))));
    if (f.adv) {
      filt.appendChild(h('div', { class: 'chips' }, Object.keys(SIZES).map((k) => chip(t('size_' + k), f.size === k, () => { f.size = k; drawFilters(); run(); }))));
      filt.appendChild(h('div', { class: 'chips' }, Object.keys(DAYS).map((k) => chip(t('date_' + k), f.date === k, () => { f.date = k; drawFilters(); run(); }))));
      filt.appendChild(h('div', { class: 'flex hs8' }, h('input', { class: 'input', placeholder: t('ext_ph'), value: f.ext, dir: 'ltr', oninput: debounce((ev) => { f.ext = ev.target.value; run(); }, 250) }),
        h('input', { class: 'input', type: 'number', placeholder: t('min_mb'), value: f.min, oninput: debounce((ev) => { f.min = ev.target.value; run(); }, 250) }), h('input', { class: 'input', type: 'number', placeholder: t('max_mb'), value: f.max, oninput: debounce((ev) => { f.max = ev.target.value; run(); }, 250) })));
      if (S.locs.length > 1) filt.appendChild(h('select', { class: 'select', onchange: (ev) => { f.loc = ev.target.value; run(); } }, h('option', { value: 'all' }, t('all_locations')), S.locs.map((l, i) => h('option', { value: i, selected: f.loc == i }, l.name))));
    } else if (S.shist.length && !f.q) filt.appendChild(h('div', { class: 'chips' }, S.shist.map((s) => chip(s, false, () => { f.q = s; drawFilters(); run(); }))));
    filt.appendChild(h('div', { style: { height: '8px' } }));
  }
  el.appendChild(filt); el.appendChild(body);
  selB = selBar(sel, () => results.filter((e) => sel.has(e.u)), ctx); el.appendChild(selB.el);
  drawFilters(); run();
  return { title: t('search'), el, fill: true, onBack() { if (sel.size) { sel.clear(); selB.sync(); run(); return true; } return false; } };
}
hooks.search = searchScreen;

// ---------------------------------------------------------------- Home
export function homeScreen() {
  const el = h('div');
  function render() {
    clear(el);
    const vol = S.device && S.device.volumes && S.device.volumes[0];
    const used = vol ? vol.total - vol.free : 0;
    const hero = h('div', { class: 'hero' });
    const ix = S.index;
    const segs = []; let leg = [];
    if (ix && vol) {
      const tot = categoryTotals(ix); let acc = 0;
      CATS.forEach((c) => { const s = Math.min(tot[c].s, Math.max(0, used - acc)); if (s > 0) { acc += s; segs.push({ v: s, color: catColor(c) }); leg.push([c, s]); } });
      if (used > acc) segs.push({ v: used - acc, color: 'rgba(255,255,255,.45)' });
    } else if (vol) segs.push({ v: used, color: '#6EA8FF' });
    const ring = h('div', { class: 'ring' }, ringSvg(segs, vol ? vol.total : 1), h('div', { class: 'mid' }, h('div', { class: 'big' }, vol ? dg(Math.round(pct(used, vol.total))) + '%' : '—'), h('div', { class: 'tiny muted' }, t('used'))));
    hero.appendChild(ring);
    hero.appendChild(h('div', { class: 'flex center', style: { marginTop: '10px', textAlign: 'center' } },
      [[t('used'), fb(used)], [t('free'), vol ? fb(vol.free) : '—'], [t('total'), vol ? fb(vol.total) : '—']].map((k) => h('div', { style: { margin: '0 12px' } }, h('div', { class: 'bold' }, k[1]), h('div', { class: 'tiny muted' }, k[0])))));
    if (leg.length) hero.appendChild(h('div', { class: 'legend' }, leg.map((l) => h('span', null, h('i', { style: { background: catColor(l[0]) } }), t('cat_' + l[0]) + ' ' + fb(l[1])))));
    hero.appendChild(h('div', { style: { marginTop: '14px', display: 'flex', justifyContent: 'center' } },
      S.locs.length ? btn(ix ? t('rescan') : t('scan_storage'), async () => { try { await ensureIndexForce(); render(); } catch (x) { toast(errText(x)); } }, 'primary', 'search') : btn(t('add_folder'), async () => { if (await addLocation()) render(); }, 'primary', 'plus')));
    if (ix) hero.appendChild(h('div', { class: 'tiny muted', style: { textAlign: 'center', marginTop: '6px' } }, t('indexed_info', { n: nf(ix.files.length), d: fd(ix.at, true) })));
    el.appendChild(hero);
    const pad = h('div', { class: 'pad vs12' }); el.appendChild(pad);
    if (S.device && S.device.volumes && S.device.volumes.length > 1) {
      pad.appendChild(h('div', { class: 'card flat vs8' }, S.device.volumes.map((v) => h('div', null, h('div', { class: 'flex between small' }, h('span', null, t(v.kind === 'internal' ? 'vol_internal' : 'vol_external')), h('span', { class: 'muted' }, fb(v.total - v.free) + ' / ' + fb(v.total))), h('div', { class: 'bar', style: { marginTop: '4px' } }, h('i', { style: { width: pct(v.total - v.free, v.total) + '%' } }))))));
    }
    pad.appendChild(h('div', { class: 'sec' }, t('quick_actions'), h('button', { class: 'small', style: { color: 'var(--primary)' }, onclick: () => toolSheetEdit(render) }, t('edit'))));
    pad.appendChild(h('div', { class: 'card' }, h('div', { class: 'tgrid' }, S.prefs.pinned.filter((id) => TOOLS[id]).map((id) => { const T = TOOLS[id]; return h('button', { class: 'tool', onclick: () => nav.push(T.open()) }, h('div', { class: 'ico', style: { background: T.color } }, ic(T.icon, 24)), t(T.title)); }))));
    // suggestions
    pad.appendChild(h('div', { class: 'sec' }, t('suggestions')));
    const sg = [];
    if (!ix) sg.push(['search', 'var(--primary)', t('sg_scan'), () => (S.locs.length ? ensureIndexForce().then(render).catch((x) => toast(errText(x))) : addLocation().then(render))]);
    else {
      const big = ix.files.filter((f) => f.s >= 500 << 20); if (big.length) sg.push(['layers', 'var(--warn)', t('sg_big', { n: nf(big.length), size: fb(big.reduce((a, f) => a + f.s, 0)) }), () => nav.push(TOOLS.large.open())]);
      const ed = emptyDirs(ix); if (ed.length) sg.push(['folder', 'var(--c-dir)', t('sg_empty', { n: nf(ed.length) }), () => nav.push(TOOLS.cleaner.open())]);
      const tf = tempFiles(ix); if (tf.length) sg.push(['clean', 'var(--ok)', t('sg_temp', { n: nf(tf.length), size: fb(tf.reduce((a, f) => a + Math.max(0, f.s), 0)) }), () => nav.push(TOOLS.cleaner.open())]);
      sg.push(['copy', 'var(--purple)', t('sg_dupes'), () => nav.push(TOOLS.dupes.open())]);
      if (ix.files.some((f) => f.c === 'image')) sg.push(['image', 'var(--c-image)', t('sg_similar'), () => nav.push(TOOLS.similar.open())]);
    }
    pad.appendChild(h('div', { class: 'rows' }, sg.map((s) => h('div', { class: 'row', onclick: s[3] }, h('div', { class: 'ico sm', style: { background: s[1] } }, ic(s[0], 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t small' }, s[2])), ic('fwd', 18)))));
    if (S.favs.length) {
      pad.appendChild(h('div', { class: 'sec' }, t('favorites')));
      pad.appendChild(h('div', { class: 'rows' }, S.favs.slice(0, 4).map((f) => h('div', { class: 'row', onclick: () => { if (f.d) { nav.go('files'); } else nav.push(previewScreen(f, [])); } }, fileIcon(f), h('div', { class: 'fill' }, h('div', { class: 'row-t ell', dir: 'auto' }, f.n), h('div', { class: 'row-s ell ltr' }, f.path))))));
    }
    if (S.recents.length) {
      pad.appendChild(h('div', { class: 'sec' }, t('recent_files')));
      pad.appendChild(h('div', { class: 'rows' }, S.recents.slice(0, 5).map((f) => h('div', { class: 'row', onclick: () => nav.push(previewScreen(f, [])) }, fileIcon(f), h('div', { class: 'fill' }, h('div', { class: 'row-t ell', dir: 'auto' }, f.n), h('div', { class: 'row-s' }, fb(f.s) + ' · ' + fd(f.t)))))));
    }
    pad.appendChild(h('div', { class: 'banner small', style: { marginTop: '16px' } }, ic('shield', 18), t('privacy_line')));
  }
  function ensureIndexForce() { if (S.index) S.index.stale = true; return ensureIndex(); }
  render();
  return { title: t('app_name'), tab: 'home', tabRoot: true, el, onShow: render, actions: [{ icon: 'search', label: t('search'), onClick: () => nav.push(searchScreen()) }, { icon: 'list', label: t('queue'), onClick: () => nav.push(TOOLS.queue.open()) }] };
}
