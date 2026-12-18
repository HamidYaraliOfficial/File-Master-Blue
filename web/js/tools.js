// tools.js - storage tools: large files, duplicates, similar images, analyzer, cleaner, forecast,
// category browsers, APK manager, queue/timeline, and the tool registry.
import { S, save, t, h, ic, clear, rpc, toast, modal, confirmBox, promptBox, sheet, bigSheet, enqueue, jobRpc, ensureIndex, mkEntry, fb, fd, nf, dg, pct, fileIcon, catColor, CATS, isHidden, sortFiles, empty, btn, errText, nav, markStale, dropFromIndex, ringSvg, categoryTotals, progressView, Q, cancelJob, togglePause, sw, thumbUrl, contentUrl } from './core.js';
import { hooks, addLocation, fileList, selBar, doDelete } from './fm.js';
import { archiveScreen, hashScreen, compareScreen, renameScreen, organizerScreen, vaultScreen } from './tools2.js';

const DAY = 86400000;

// ---------------------------------------------------------------- helpers
export function emptyDirs(ix) {
  const has = new Set();
  ix.files.forEach((f) => has.add(f.p)); ix.dirs.forEach((d) => has.add(d.p));
  return ix.dirs.filter((d) => !has.has(d.u));
}
const TEMP_X = ['tmp', 'temp', 'bak', 'old', 'crdownload', 'part', 'partial', 'dmp', 'chk'];
const TEMP_N = ['thumbs.db', 'desktop.ini', '.ds_store'];
export function tempFiles(ix) {
  return ix.files.filter((f) => TEMP_X.indexOf(f.x) >= 0 || TEMP_N.indexOf(f.n.toLowerCase()) >= 0 || f.path.indexOf('/.thumbnails/') >= 0 || f.n.charAt(0) === '~' || (f.s === 0 && f.c !== 'dir'));
}
function gated(fn) {
  const el = h('div', { class: 'pad vs12' });
  function draw() {
    clear(el);
    if (!S.locs.length) { el.appendChild(empty('folder', t('no_locs_title'), t('no_locs_sub'), btn(t('add_folder'), async () => { if (await addLocation()) draw(); }, 'primary', 'plus'))); return; }
    if (!S.index || S.index.stale) {
      el.appendChild(empty('search', t('need_scan_title'), t('need_scan_sub'), btn(t('scan_now'), async () => {
        const pv = progressView(); el.appendChild(pv.el);
        try { const p = ensureIndex(); track(p, pv); await p; draw(); } catch (e) { toast(errText(e)); draw(); }
      }, 'primary', 'search')));
      return;
    }
    fn(el, S.index, draw);
  }
  draw();
  return { el, draw };
}
export function track(promise, pv) {
  const j = promise.job; if (!j) return;
  const f = () => pv.set(j.progress, j.msg);
  Q.subs.push(f);
  const rm = () => { const i = Q.subs.indexOf(f); if (i >= 0) Q.subs.splice(i, 1); };
  promise.then(rm, rm);
}
const stat = (label, val) => h('div', { style: { margin: '0 10px', textAlign: 'center' } }, h('div', { class: 'bold' }, val), h('div', { class: 'tiny muted' }, label));
function listBlock(items, opts) {
  // list + selection bar bundled; returns {el, sync}
  const sel = new Set(); const wrap = h('div'); let selB, fl;
  const ctx = { onChanged: opts.onChanged || (() => {}) };
  const holder = h('div');
  selB = selBar(sel, () => items.filter((e) => sel.has(e.u)), ctx);
  fl = fileList({ items, view: opts.view || 'list', sel, showPath: true, onOpen: (e) => (e.d ? toast(e.path) : nav.push(hooks.preview(e, items))), onSel: () => selB.sync() });
  holder.appendChild(fl.el); wrap.appendChild(holder);
  return { el: wrap, bar: selB.el, sel };
}

// ---------------------------------------------------------------- Large files
export function largeScreen() {
  let thr = 100 << 20; let cust = null;
  const foot = h('div');
  const g = gated((el, ix, redraw) => {
    const sel = new Set(); let selB; const ctx = { onChanged() { redraw(); } };
    const chips = h('div', { class: 'chips' });
    const res = h('div');
    function draw() {
      clear(chips);
      [[10, '10 MB'], [50, '50 MB'], [100, '100 MB'], [500, '500 MB'], [1024, '1 GB']].forEach((o) => chips.appendChild(h('button', { class: 'chip' + (thr === o[0] << 20 && !cust ? ' on' : ''), onclick: () => { thr = o[0] << 20; cust = null; draw(); } }, dg(o[1]))));
      chips.appendChild(h('button', { class: 'chip' + (cust ? ' on' : ''), onclick: async () => { const v = await promptBox(t('custom_size'), t('size_mb'), cust ? String(cust) : '200'); if (v && +v > 0) { cust = +v; thr = cust * 1048576; draw(); } } }, cust ? dg(cust + ' MB') : t('custom')));
      clear(res); sel.clear();
      const list = ix.files.filter((f) => f.s >= thr).sort((a, b) => b.s - a.s);
      const total = list.reduce((a, f) => a + f.s, 0);
      res.appendChild(h('div', { class: 'card flat flex center' }, stat(t('files'), nf(list.length)), stat(t('total'), fb(total))));
      if (!list.length) { res.appendChild(empty('layers', t('no_large'))); return; }
      selB = selBar(sel, () => list.filter((e) => sel.has(e.u)), ctx);
      const fl = fileList({ items: list.slice(0, 1000), view: 'list', sel, showPath: true, onOpen: (e) => nav.push(hooks.preview(e, list)), onSel: () => selB.sync() });
      res.appendChild(h('div', { style: { marginTop: '12px' } }, fl.el));
      foot.replaceChildren(selB.el);
    }
    el.appendChild(chips); el.appendChild(res); draw();
  });
  return { title: t('tool_large'), el: g.el, foot };
}

// ---------------------------------------------------------------- Duplicate finder (exact, SHA-256 of content)
export function dupesScreen() {
  let minSize = 1024, scope = 'all', strat = 'newest'; let groups = null; const sel = new Set();
  const g = gated((el, ix, redraw) => {
    const out = h('div', { class: 'vs12' });
    const opts = h('div', { class: 'card vs12' });
    el.appendChild(h('div', { class: 'banner' }, ic('info', 20), t('dupes_info')));
    el.appendChild(opts); el.appendChild(out);
    function drawOpts() {
      clear(opts);
      opts.appendChild(h('div', { class: 'small muted' }, t('min_size')));
      opts.appendChild(h('div', { class: 'chips' }, [[1024, '1 KB'], [102400, '100 KB'], [1048576, '1 MB'], [10485760, '10 MB']].map((o) => h('button', { class: 'chip' + (minSize === o[0] ? ' on' : ''), onclick: () => { minSize = o[0]; drawOpts(); } }, dg(o[1])))));
      opts.appendChild(h('div', { class: 'chips' }, ['all', 'media', 'docs'].map((k) => h('button', { class: 'chip' + (scope === k ? ' on' : ''), onclick: () => { scope = k; drawOpts(); } }, t('scope_' + k)))));
      opts.appendChild(btn(t('start_scan'), start, 'primary block', 'search'));
    }
    async function start() {
      const byU = new Map(); ix.files.forEach((f) => byU.set(f.u, f));
      let cand = ix.files.filter((f) => f.s >= minSize && (scope === 'all' || (scope === 'media' ? ['image', 'video', 'audio'].indexOf(f.c) >= 0 : ['doc', 'archive', 'apk', 'code'].indexOf(f.c) >= 0)));
      const sz = new Map(); cand.forEach((f) => sz.set(f.s, (sz.get(f.s) || 0) + 1)); cand = cand.filter((f) => sz.get(f.s) > 1);
      clear(out);
      if (!cand.length) { out.appendChild(empty('copy', t('no_dupes'))); return; }
      const pv = progressView(); out.appendChild(pv.el);
      out.appendChild(btn(t('cancel'), () => cancelJob(p.job), 'ghost block'));
      const p = enqueue(t('job_dupes'), 'dupes', (upd, job) => jobRpc(job, upd, 'dupes', { items: cand.map((f) => ({ u: f.u, s: f.s })) }, (pr) => [pr.items ? pr.itemsDone / pr.items : 0, (pr.phase === 'verify' ? t('verifying') : t('hashing')) + ' ' + (pr.file ? decodeURIComponent(pr.file.split('%2F').pop()) : '')]));
      track(p, pv);
      try {
        const r = await p;
        groups = r.groups.map((gr) => ({ size: gr.size, hash: gr.hash, items: gr.uris.map((u) => byU.get(u)).filter(Boolean) })).filter((gr) => gr.items.length > 1).sort((a, b) => b.size * (b.items.length - 1) - a.size * (a.items.length - 1));
        sel.clear(); showResults();
      } catch (e) { clear(out); if (e.message !== 'cancelled') out.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), errText(e))); }
    }
    function pick(gr) {
      const s = gr.items.slice().sort((a, b) => (strat === 'newest' ? b.t - a.t : strat === 'oldest' ? a.t - b.t : a.path.length - b.path.length));
      gr.items.forEach((f) => sel.delete(f.u)); s.slice(1).forEach((f) => sel.add(f.u));
    }
    function showResults() {
      clear(out);
      if (!groups.length) { out.appendChild(empty('check', t('no_dupes'))); return; }
      const free = groups.reduce((a, gr) => a + gr.size * (gr.items.length - 1), 0);
      out.appendChild(h('div', { class: 'card' }, h('div', { class: 'flex center' }, stat(t('groups'), nf(groups.length)), stat(t('reclaimable'), fb(free))),
        h('div', { class: 'small muted', style: { margin: '10px 0 4px' } }, t('keep_which')),
        h('div', { class: 'chips' }, ['newest', 'oldest', 'shortest'].map((k) => h('button', { class: 'chip' + (strat === k ? ' on' : ''), onclick: () => { strat = k; showResults(); } }, t('keep_' + k)))),
        h('div', { class: 'flex hs8', style: { marginTop: '10px' } }, btn(t('auto_select'), () => { groups.forEach(pick); showResults(); }, 'sm'), btn(t('clear_sel'), () => { sel.clear(); showResults(); }, 'ghost sm')),
        h('div', { class: 'tiny muted', style: { marginTop: '8px' } }, t('dupes_safe'))));
      groups.slice(0, 150).forEach((gr) => {
        out.appendChild(h('div', { class: 'card flat group' }, h('div', { class: 'flex between small', style: { marginBottom: '6px' } }, h('b', null, t('n_copies', { n: nf(gr.items.length) }) + ' · ' + fb(gr.size)), h('span', { class: 'pill ltr' }, 'SHA-256 ' + gr.hash.slice(0, 8))),
          gr.items.map((f) => { const on = sel.has(f.u); return h('div', { class: 'row' + (on ? ' sel' : ''), style: { padding: '6px 0', minHeight: '48px' }, onclick: () => { if (!on && gr.items.filter((x) => !sel.has(x.u)).length <= 1) { toast(t('keep_one')); return; } if (on) sel.delete(f.u); else sel.add(f.u); showResults(); } }, h('div', { class: 'chk always' + (on ? ' on' : '') }, ic('check', 14)), fileIcon(f, 'sm'), h('div', { class: 'fill' }, h('div', { class: 'row-s ell ltr', dir: 'auto', style: { color: 'var(--text)' } }, f.path), h('div', { class: 'row-s' }, fd(f.t, true) + (on ? ' · ' + t('will_delete') : ' · ' + t('will_keep'))))); })));
      });
      if (groups.length > 150) out.appendChild(h('div', { class: 'small muted' }, t('showing_first', { n: nf(150) })));
      if (sel.size) {
        const items = groups.flatMap((gr) => gr.items).filter((f) => sel.has(f.u));
        out.appendChild(h('div', { style: { position: 'sticky', bottom: '0', padding: '8px 0', background: 'var(--bg)' } }, btn(t('review_delete', { n: nf(items.length), size: fb(items.reduce((a, f) => a + f.s, 0)) }), async () => {
          if (await doDelete(items, null)) { const gone = new Set(items.map((f) => f.u)); groups.forEach((gr) => { gr.items = gr.items.filter((f) => !gone.has(f.u)); }); groups = groups.filter((gr) => gr.items.length > 1); sel.clear(); showResults(); }
        }, 'danger block', 'trash')));
      }
    }
    drawOpts(); if (groups) showResults();
  });
  return { title: t('tool_dupes'), el: g.el };
}

// ---------------------------------------------------------------- Similar images (perceptual dHash)
export function similarScreen() {
  let level = 8; let groups = null; const sel = new Set();
  const g = gated((el, ix) => {
    const out = h('div', { class: 'vs12' }); const opts = h('div', { class: 'card vs12' });
    el.appendChild(h('div', { class: 'banner' }, ic('info', 20), t('similar_info'))); el.appendChild(opts); el.appendChild(out);
    function drawOpts() {
      clear(opts);
      opts.appendChild(h('div', { class: 'small muted' }, t('sensitivity')));
      opts.appendChild(h('div', { class: 'seg' }, [[4, 'strict'], [8, 'normal'], [12, 'loose']].map((o) => h('button', { class: level === o[0] ? 'on' : '', onclick: () => { level = o[0]; drawOpts(); } }, t('sens_' + o[1])))));
      opts.appendChild(btn(t('start_scan'), start, 'primary block', 'search'));
    }
    async function start() {
      const imgs = ix.files.filter((f) => f.c === 'image' && f.s > 2048 && ['gif', 'svg'].indexOf(f.x) < 0); const byU = new Map(); imgs.forEach((f) => byU.set(f.u, f));
      clear(out); if (imgs.length < 2) { out.appendChild(empty('image', t('no_images'))); return; }
      const pv = progressView(); out.appendChild(pv.el); out.appendChild(btn(t('cancel'), () => cancelJob(p.job), 'ghost block'));
      const p = enqueue(t('job_similar'), 'similar', (upd, job) => jobRpc(job, upd, 'similar', { items: imgs.map((f) => ({ u: f.u })), maxDist: level }, (pr) => [pr.items ? pr.itemsDone / pr.items : 0, pr.phase === 'group' ? t('grouping') : t('analyzing')]));
      track(p, pv);
      try { const r = await p; groups = r.groups.map((gr) => ({ files: gr.files.map((f) => Object.assign({ e: byU.get(f.u) }, f)).filter((f) => f.e) })).filter((gr) => gr.files.length > 1); sel.clear(); show(r.truncated); } catch (e) { clear(out); if (e.message !== 'cancelled') out.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), errText(e))); }
    }
    function show(trunc) {
      clear(out);
      if (!groups.length) { out.appendChild(empty('check', t('no_similar'))); return; }
      out.appendChild(h('div', { class: 'banner warn small' }, ic('warn', 18), t('similar_warn')));
      if (trunc) out.appendChild(h('div', { class: 'small muted' }, t('similar_trunc')));
      groups.slice(0, 80).forEach((gr) => {
        out.appendChild(h('div', { class: 'card flat group' }, h('div', { class: 'small muted', style: { marginBottom: '6px' } }, t('visually_similar') + ' · ' + t('n_images', { n: nf(gr.files.length) })),
          h('div', { class: 'thumbrow' }, gr.files.map((f) => { const on = sel.has(f.e.u); return h('div', { style: { width: '104px', position: 'relative' }, onclick: () => { if (on) sel.delete(f.e.u); else { if (gr.files.filter((x) => !sel.has(x.e.u)).length <= 1) { toast(t('keep_one')); return; } sel.add(f.e.u); } show(trunc); } },
            h('img', { src: thumbUrl(f.e.u, 200), alt: '', style: { width: '104px', height: '104px', objectFit: 'cover', borderRadius: '10px', outline: on ? '3px solid var(--danger)' : 'none', background: 'var(--light)' } }),
            h('div', { class: 'tiny muted ell', style: { textAlign: 'center' } }, dg(f.w + '×' + f.h) + ' · ' + fb(f.e.s)), h('div', { class: 'tiny', style: { textAlign: 'center', color: 'var(--primary)' } }, f.d === 0 ? t('same_look') : dg(Math.round((1 - f.d / 64) * 100)) + '%')); })),
          h('div', { style: { marginTop: '8px' } }, btn(t('compare_side'), () => compareModal(gr), 'sm', 'compare'))));
      });
      if (sel.size) { const items = groups.flatMap((gr) => gr.files.map((f) => f.e)).filter((f) => sel.has(f.u)); out.appendChild(h('div', { style: { position: 'sticky', bottom: 0, padding: '8px 0', background: 'var(--bg)' } }, btn(t('review_delete', { n: nf(items.length), size: fb(items.reduce((a, f) => a + f.s, 0)) }), async () => { if (await doDelete(items, null)) { const gone = new Set(items.map((f) => f.u)); groups.forEach((gr) => { gr.files = gr.files.filter((f) => !gone.has(f.e.u)); }); groups = groups.filter((gr) => gr.files.length > 1); sel.clear(); show(trunc); } }, 'danger block', 'trash'))); }
    }
    function compareModal(gr) {
      const a = gr.files[0], b = gr.files[1];
      bigSheet(t('compare_side'), h('div', { class: 'vs8' }, h('div', { class: 'pair' }, [a, b].map((f) => h('div', null, h('img', { src: contentUrl(f.e.u), alt: '' }), h('div', { class: 'tiny muted ltr', style: { marginTop: '4px', wordBreak: 'break-all' } }, f.e.path), h('div', { class: 'tiny' }, dg(f.w + '×' + f.h) + ' · ' + fb(f.e.s) + ' · ' + fd(f.e.t))))), h('div', { class: 'small muted' }, t('visual_only'))));
    }
    drawOpts(); if (groups) show();
  });
  return { title: t('tool_similar'), el: g.el };
}

// ---------------------------------------------------------------- Storage analyzer
export function folderSizes(ix) {
  const m = new Map();
  ix.files.forEach((f) => {
    const segs = f.path.split('/'); segs.pop(); let p = '';
    for (const s of segs) { p = p ? p + '/' + s : s; let r = m.get(p); if (!r) { r = { path: p, size: 0, files: 0, last: 0, big: 0 }; m.set(p, r); } r.size += Math.max(0, f.s); r.files++; r.last = Math.max(r.last, f.t); if (f.s >= 100 << 20) r.big++; }
  });
  return Array.from(m.values());
}
export function folderFiles(ix, path) { return ix.files.filter((f) => f.path.indexOf(path + '/') === 0); }
function folderScreen(path) {
  const el = h('div', { class: 'pad' });
  const files = folderFiles(S.index, path).sort((a, b) => b.s - a.s);
  el.appendChild(h('div', { class: 'small muted ltr', style: { marginBottom: '8px' } }, path + ' · ' + nf(files.length) + ' · ' + fb(files.reduce((a, f) => a + Math.max(0, f.s), 0))));
  const lb = listBlock(files.slice(0, 1000), {}); el.appendChild(lb.el);
  return { title: path.split('/').pop(), el, foot: lb.bar };
}
export function analyzerScreen() {
  let tab = 'cat';
  const g = gated((el, ix) => {
    const body = h('div', { class: 'vs12' }); const seg = h('div', { class: 'seg' });
    el.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('analyzer_limit')));
    el.appendChild(seg); el.appendChild(body);
    const fs = folderSizes(ix);
    const topRows = (list, sub, n) => h('div', { class: 'rows' }, list.slice(0, n || 10).map((f) => h('div', { class: 'row', onclick: () => nav.push(folderScreen(f.path)) }, h('div', { class: 'ico', style: { background: 'var(--c-dir)' } }, ic('folder')), h('div', { class: 'fill' }, h('div', { class: 'row-t ell ltr', dir: 'auto' }, f.path), h('div', { class: 'row-s' }, sub(f))), ic('fwd', 18))));
    function draw() {
      clear(seg); ['cat', 'folders', 'insights'].forEach((k) => seg.appendChild(h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; draw(); } }, t('an_' + k))));
      clear(body);
      if (tab === 'cat') {
        const tot = categoryTotals(ix); const sum = CATS.reduce((a, c) => a + tot[c].s, 0);
        const segs = CATS.filter((c) => tot[c].s > 0).map((c) => ({ v: tot[c].s, color: catColor(c) }));
        body.appendChild(h('div', { class: 'card' }, h('div', { class: 'ring', style: { color: 'var(--text)' } }, ringSvg(segs, sum, 'var(--line)'), h('div', { class: 'mid' }, h('div', { class: 'big' }, fb(sum)), h('div', { class: 'tiny muted' }, t('files_n', { n: nf(ix.files.length) }))))));
        body.appendChild(h('div', { class: 'rows' }, CATS.filter((c) => tot[c].n).sort((a, b) => tot[b].s - tot[a].s).map((c) => h('div', { class: 'row' }, h('div', { class: 'ico sm', style: { background: catColor(c) } }, ic({ image: 'image', video: 'video', audio: 'audio', doc: 'doc', archive: 'archive', apk: 'apk', code: 'code' }[c] || 'file', 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, t('cat_' + c)), h('div', { class: 'bar', style: { marginTop: '5px' } }, h('i', { style: { width: pct(tot[c].s, sum) + '%', background: catColor(c) } }))), h('div', { style: { textAlign: 'end' } }, h('div', { class: 'small bold' }, fb(tot[c].s)), h('div', { class: 'tiny muted' }, nf(tot[c].n)))))));
      } else if (tab === 'folders') {
        const sec = (title, node) => { body.appendChild(h('div', { class: 'sec' }, title)); body.appendChild(node); };
        sec(t('largest_folders'), topRows(fs.slice().sort((a, b) => b.size - a.size), (f) => fb(f.size) + ' · ' + t('files_n', { n: nf(f.files) })));
        sec(t('most_files'), topRows(fs.slice().sort((a, b) => b.files - a.files), (f) => t('files_n', { n: nf(f.files) }) + ' · ' + fb(f.size), 6));
        sec(t('recent_changes'), topRows(fs.slice().sort((a, b) => b.last - a.last), (f) => fd(f.last, true), 6));
        const bigf = fs.filter((f) => f.big > 0).sort((a, b) => b.big - a.big); if (bigf.length) sec(t('with_big_files'), topRows(bigf, (f) => t('big_n', { n: nf(f.big) }) + ' · ' + fb(f.size), 6));
        const ed = emptyDirs(ix); sec(t('empty_folders') + ' (' + nf(ed.length) + ')', ed.length ? h('div', { class: 'rows' }, ed.slice(0, 15).map((d) => h('div', { class: 'row' }, h('div', { class: 'ico sm light' }, ic('folder', 18)), h('div', { class: 'fill row-s ltr', dir: 'auto' }, d.path)))) : h('div', { class: 'small muted' }, t('none')));
        const small = fs.slice().sort((a, b) => a.size - b.size).filter((f) => f.files > 0); sec(t('smallest_folders'), topRows(small, (f) => fb(f.size) + ' · ' + t('files_n', { n: nf(f.files) }), 5));
      } else {
        const now = Date.now(); const old = ix.files.filter((f) => f.t && f.t < now - 365 * DAY); const fresh = ix.files.filter((f) => f.t > now - 30 * DAY);
        const odd = ix.files.filter((f) => !f.x || /\.(jpe?g|png|pdf|docx?|zip|mp4)\.(exe|apk|bat|js|vbs|scr)$/i.test(f.n)); const other = ix.files.filter((f) => f.c === 'other'); const arch = ix.files.filter((f) => f.c === 'archive').sort((a, b) => b.s - a.s);
        const row = (icn, col, title, n, size, fn) => h('div', { class: 'row', onclick: fn }, h('div', { class: 'ico sm', style: { background: col } }, ic(icn, 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, title), h('div', { class: 'row-s' }, t('files_n', { n: nf(n) }) + ' · ' + fb(size))), ic('fwd', 18));
        const open = (title, list) => { const e2 = h('div', { class: 'pad' }); const lb = listBlock(list.slice(0, 1000), {}); e2.appendChild(lb.el); nav.push({ title, el: e2, foot: lb.bar }); };
        const sum = (l) => l.reduce((a, f) => a + Math.max(0, f.s), 0);
        body.appendChild(h('div', { class: 'rows' }, row('clock', 'var(--text2)', t('in_old'), old.length, sum(old), () => open(t('in_old'), old.sort((a, b) => b.s - a.s))), row('star', 'var(--ok)', t('in_new'), fresh.length, sum(fresh), () => open(t('in_new'), fresh.sort((a, b) => b.t - a.t))), row('warn', 'var(--warn)', t('in_odd'), odd.length, sum(odd), () => open(t('in_odd'), odd)), row('file', 'var(--c-other)', t('in_uncat'), other.length, sum(other), () => open(t('in_uncat'), other.sort((a, b) => b.s - a.s))), row('archive', 'var(--c-archive)', t('in_arch'), arch.length, sum(arch), () => open(t('in_arch'), arch))));
      }
    }
    draw();
  });
  return { title: t('tool_analyzer'), el: g.el };
}

// ---------------------------------------------------------------- Smart cleaner (suggest -> review -> confirm)
export function cleanerScreen() {
  const g = gated((el, ix, redraw) => {
    const now = Date.now();
    const secs = [
      { id: 'empty', icon: 'folder', color: 'var(--c-dir)', title: t('cl_empty'), sub: t('cl_empty_s'), items: emptyDirs(ix) },
      { id: 'temp', icon: 'clean', color: 'var(--ok)', title: t('cl_temp'), sub: t('cl_temp_s'), items: tempFiles(ix) },
      { id: 'apk', icon: 'apk', color: 'var(--c-apk)', title: t('cl_apk'), sub: t('cl_apk_s'), items: ix.files.filter((f) => f.c === 'apk') },
      { id: 'old', icon: 'clock', color: 'var(--warn)', title: t('cl_old'), sub: t('cl_old_s'), items: ix.files.filter((f) => f.s >= 100 << 20 && f.t && f.t < now - 180 * DAY) }
    ];
    const sel = new Set(); const out = h('div', { class: 'vs12' });
    el.appendChild(h('div', { class: 'banner' }, ic('shield', 20), t('cleaner_rules'))); el.appendChild(out);
    const open = {};
    function draw() {
      clear(out);
      secs.forEach((s) => {
        const sz = s.items.reduce((a, f) => a + Math.max(0, f.s), 0); const all = s.items.length && s.items.every((f) => sel.has(f.u)); const some = s.items.some((f) => sel.has(f.u));
        const card = h('div', { class: 'card flat' });
        card.appendChild(h('div', { class: 'flex' }, h('div', { class: 'ico', style: { background: s.color } }, ic(s.icon, 22)), h('div', { class: 'fill', style: { padding: '0 12px' }, onclick: () => { open[s.id] = !open[s.id]; draw(); } }, h('div', { class: 'row-t' }, s.title), h('div', { class: 'row-s' }, s.items.length ? t('files_n', { n: nf(s.items.length) }) + ' · ' + fb(sz) : t('none'))),
          s.items.length ? h('div', { class: 'chk always' + (all ? ' on' : some ? ' half' : ''), onclick: () => { s.items.forEach((f) => (all ? sel.delete(f.u) : sel.add(f.u))); draw(); } }, ic('check', 14)) : null));
        card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, s.sub));
        if (open[s.id] && s.items.length) card.appendChild(h('div', { style: { marginTop: '8px' } }, s.items.slice(0, 60).map((f) => h('div', { class: 'row' + (sel.has(f.u) ? ' sel' : ''), style: { minHeight: '44px', padding: '4px 0' }, onclick: () => { if (sel.has(f.u)) sel.delete(f.u); else sel.add(f.u); draw(); } }, h('div', { class: 'chk always' + (sel.has(f.u) ? ' on' : '') }, ic('check', 14)), h('div', { class: 'fill' }, h('div', { class: 'row-s ell ltr', dir: 'auto', style: { color: 'var(--text)' } }, f.path), h('div', { class: 'row-s' }, f.d ? t('folder') : fb(f.s) + ' · ' + fd(f.t)))))));
        out.appendChild(card);
      });
      out.appendChild(h('div', { class: 'rows' }, h('div', { class: 'row', onclick: () => nav.push(dupesScreen()) }, h('div', { class: 'ico sm', style: { background: 'var(--purple)' } }, ic('copy', 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, t('tool_dupes'))), ic('fwd', 18)), h('div', { class: 'row', onclick: () => nav.push(similarScreen()) }, h('div', { class: 'ico sm', style: { background: 'var(--c-image)' } }, ic('image', 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, t('tool_similar'))), ic('fwd', 18))));
      const items = secs.flatMap((s) => s.items).filter((f) => sel.has(f.u));
      if (items.length) out.appendChild(h('div', { style: { position: 'sticky', bottom: 0, padding: '8px 0', background: 'var(--bg)' } }, btn(t('clean_selected', { n: nf(items.length), size: fb(items.reduce((a, f) => a + Math.max(0, f.s), 0)) }), async () => { if (await doDelete(items, null)) { sel.clear(); secs.forEach((s) => { s.items = s.items.filter((f) => !items.some((x) => x.u === f.u)); }); draw(); } }, 'danger block', 'trash')));
    }
    draw();
  });
  return { title: t('tool_cleaner'), el: g.el };
}

// ---------------------------------------------------------------- Storage forecast (from real, recorded snapshots)
export function forecastScreen() {
  const el = h('div', { class: 'pad vs12' });
  const snaps = S.snaps.filter((s) => s.used > 0);
  el.appendChild(h('div', { class: 'banner' }, ic('info', 20), t('forecast_info')));
  if (snaps.length < 2 || snaps[snaps.length - 1].t - snaps[0].t < DAY * 0.9) {
    el.appendChild(empty('trend', t('fc_need_title'), t('fc_need_sub', { n: nf(snaps.length) })));
    if (snaps.length) el.appendChild(h('div', { class: 'card flat small muted' }, t('fc_last', { d: fd(snaps[snaps.length - 1].t, true), u: fb(snaps[snaps.length - 1].used) })));
    return { title: t('tool_forecast'), el };
  }
  const a = snaps[0], b = snaps[snaps.length - 1]; const days = (b.t - a.t) / DAY; const rate = (b.used - a.used) / days; const free = b.devTotal - b.used;
  el.appendChild(h('div', { class: 'card flat flex center wrap' }, stat(t('fc_rate'), (rate >= 0 ? '+' : '−') + fb(Math.abs(rate)) + '/' + t('day')), stat(t('period'), t('days_n', { n: nf(Math.round(days)) })), stat(t('fc_free'), fb(free))));
  const verdict = rate > 0 ? t('fc_full_in', { n: nf(Math.max(1, Math.round(free / rate))) }) : t('fc_not_growing');
  el.appendChild(h('div', { class: 'banner ' + (rate > 0 && free / rate < 30 ? 'warn' : 'okb') }, ic(rate > 0 && free / rate < 30 ? 'warn' : 'check', 20), verdict));
  // chart (inline SVG)
  const W = 320, H = 120, ns = 'http://www.w3.org/2000/svg'; const xs = snaps.map((s) => s.t), ys = snaps.map((s) => s.used);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys) || 1;
  const pt = (s) => ((s.t - x0) / (x1 - x0 || 1) * (W - 10) + 5).toFixed(1) + ',' + (H - 8 - (s.used - y0) / (y1 - y0 || 1) * (H - 16)).toFixed(1);
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.style.width = '100%';
  const pl = document.createElementNS(ns, 'polyline'); pl.setAttribute('points', snaps.map(pt).join(' ')); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', 'var(--primary)'); pl.setAttribute('stroke-width', 2.5); pl.setAttribute('stroke-linejoin', 'round'); svg.appendChild(pl);
  el.appendChild(h('div', { class: 'card' }, h('div', { class: 'small muted' }, t('fc_chart')), svg));
  // growing folders
  const prev = {}; (a.top || []).forEach((r) => { prev[r[0]] = r[1]; });
  const grow = (b.top || []).map((r) => [r[0], r[1] - (prev[r[0]] || 0)]).filter((r) => r[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, 8);
  if (grow.length) { el.appendChild(h('div', { class: 'sec' }, t('fc_growth'))); el.appendChild(h('div', { class: 'rows' }, grow.map((r) => h('div', { class: 'row' }, h('div', { class: 'ico sm light' }, ic('folder', 18)), h('div', { class: 'fill row-s ltr', dir: 'auto', style: { color: 'var(--text)' } }, r[0]), h('b', { class: 'small' }, '+' + fb(r[1])))))); }
  if (S.index) { const recent = S.index.files.filter((f) => f.t > Date.now() - 30 * DAY); el.appendChild(h('div', { class: 'card flat small' }, t('fc_added', { n: nf(recent.length), size: fb(recent.reduce((s2, f) => s2 + Math.max(0, f.s), 0)) }))); }
  return { title: t('tool_forecast'), el };
}

// ---------------------------------------------------------------- category browsers (+ downloads)
export function categoryScreen(cat, title) {
  const foot = h('div');
  const g = gated((el, ix, redraw) => {
    const pred = cat === 'downloads' ? (f) => /(^|\/)(download|downloads|دانلود|دانلودها)(\/|$)/i.test(f.path) : (f) => f.c === cat;
    let q = ''; let sortK = 'date';
    const all = ix.files.filter(pred);
    const head = h('div', { class: 'flex hs8' }, h('div', { class: 'inline-in' }, ic('search', 18), h('input', { placeholder: t('filter_here'), dir: 'auto', oninput: (ev) => { q = ev.target.value.toLowerCase(); draw(); } })),
      h('button', { class: 'btn sm', onclick: () => sheet(t('sort_by'), [['date', t('sort_date')], ['size', t('sort_size')], ['name', t('sort_name')]].map((o) => ({ icon: 'sort', label: o[1], onClick: () => { sortK = o[0]; draw(); } }))) }, ic('sort', 16), t('sort_by')));
    const res = h('div'); el.appendChild(head); el.appendChild(res);
    const sel = new Set(); let selB; const ctx = { onChanged() { redraw(); } };
    function draw() {
      clear(res); sel.clear();
      let list = all.filter((f) => !q || f.n.toLowerCase().indexOf(q) >= 0 || f.path.toLowerCase().indexOf(q) >= 0);
      list = sortFiles(list.map((f) => Object.assign({}, f, { d: false })), sortK, sortK === 'name').slice(0, 5000);
      if (sortK !== 'name') list.sort((a, b) => (sortK === 'size' ? b.s - a.s : b.t - a.t));
      res.appendChild(h('div', { class: 'small muted', style: { margin: '8px 2px' } }, t('files_n', { n: nf(list.length) }) + ' · ' + fb(list.reduce((a, f) => a + Math.max(0, f.s), 0))));
      if (!list.length) { res.appendChild(empty('file', t('none'))); return; }
      selB = selBar(sel, () => list.filter((e) => sel.has(e.u)), ctx);
      const fl = fileList({ items: list, view: cat === 'image' || cat === 'video' ? 'grid' : 'list', sel, showPath: true, onOpen: (e) => nav.push(hooks.preview(e, list)), onSel: () => selB.sync() });
      res.appendChild(fl.el); foot.replaceChildren(selB.el);
    }
    draw();
  });
  return { title: title, el: g.el, foot };
}

// ---------------------------------------------------------------- APK manager
export function apkScreen() {
  const info = new Map();
  const g = gated((el, ix, redraw) => {
    const apks = ix.files.filter((f) => f.c === 'apk').sort((a, b) => b.t - a.t);
    el.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('apk_note')));
    const out = h('div', { class: 'vs12' }); el.appendChild(btn(t('apk_analyze_all'), async () => {
      const pv = progressView(); out.prepend(pv.el);
      const p = enqueue(t('job_apk'), 'apk', async (upd, job) => { for (let i = 0; i < apks.length; i++) { if (job.cancelled) throw new Error('cancelled'); upd(i / apks.length, apks[i].n); try { info.set(apks[i].u, await rpc('apkInfo', { uri: apks[i].u })); } catch (e) { info.set(apks[i].u, { error: errText(e) }); } } });
      track(p, pv); try { await p; } catch (e) { /* cancelled */ } draw();
    }, 'primary block', 'apk')); el.appendChild(out);
    function draw() {
      clear(out);
      if (!apks.length) { out.appendChild(empty('apk', t('none'))); return; }
      const byPkg = {}; apks.forEach((a) => { const i = info.get(a.u); if (i && i.package) (byPkg[i.package] = byPkg[i.package] || []).push([a, i]); });
      out.appendChild(h('div', { class: 'rows' }, apks.map((a) => { const i = info.get(a.u); const grp = i && i.package ? byPkg[i.package] : null; const diffCert = grp && grp.some((x) => x[1].cert !== i.cert);
        return h('div', { class: 'row', onclick: () => nav.push(hooks.preview(a, apks)) }, fileIcon(a), h('div', { class: 'fill' }, h('div', { class: 'row-t ell', dir: 'auto' }, i && i.label ? i.label : a.n), h('div', { class: 'row-s ell' }, i && i.package ? i.package + ' · ' + i.version + ' (' + i.versionCode + ')' : fb(a.s) + ' · ' + fd(a.t)), i && i.error ? h('div', { class: 'row-s dangerc' }, i.error) : null, grp && grp.length > 1 ? h('span', { class: 'badge' + (diffCert ? ' err' : '') }, diffCert ? t('apk_cert_diff') : t('apk_versions', { n: nf(grp.length) })) : null)); })));
    }
    draw();
  });
  return { title: t('tool_apk'), el: g.el };
}

// ---------------------------------------------------------------- Operation queue + timeline
export function queueScreen() {
  const el = h('div', { class: 'pad vs12' });
  function draw() {
    clear(el);
    el.appendChild(h('div', { class: 'flex between' }, h('b', null, t('queue')), btn(Q.paused ? t('resume') : t('pause_queue'), togglePause, 'sm', Q.paused ? 'play' : 'pause')));
    if (Q.paused) el.appendChild(h('div', { class: 'banner warn small' }, ic('pause', 18), t('queue_paused_note')));
    if (!Q.items.length) el.appendChild(h('div', { class: 'small muted' }, t('queue_empty')));
    el.appendChild(h('div', { class: 'rows' }, Q.items.slice(0, 30).map((j) => h('div', { class: 'row', style: { alignItems: 'flex-start' } }, h('div', { class: 'fill', style: { padding: '0' } }, h('div', { class: 'row-t' }, j.title), j.status === 'running' ? h('div', { class: 'bar', style: { margin: '6px 0' } }, h('i', { style: { width: Math.round(j.progress * 100) + '%' } })) : null, h('div', { class: 'row-s ell' }, j.msg || j.err || ' ')),
      h('div', { style: { textAlign: 'end' } }, h('span', { class: 'badge ' + ({ done: 'ok', failed: 'err', cancelled: 'warn' }[j.status] || '') }, t('st_' + j.status)), (j.status === 'running' || j.status === 'queued') ? h('div', null, h('button', { class: 'small dangerc', onclick: () => cancelJob(j) }, t('cancel'))) : null)))));
    el.appendChild(h('div', { class: 'sec' }, t('timeline'), S.hist.length ? h('button', { class: 'small dangerc', onclick: async () => { if (await confirmBox(t('clear_history'), t('clear_history_q'), t('clear'), true)) { S.hist = []; save('hist'); draw(); } } }, t('clear')) : null));
    if (!S.prefs.history) el.appendChild(h('div', { class: 'small muted' }, t('history_off')));
    else if (!S.hist.length) el.appendChild(h('div', { class: 'small muted' }, t('none')));
    else el.appendChild(h('div', { class: 'rows' }, S.hist.slice(0, 60).map((x) => h('div', { class: 'row' }, h('div', { class: 'fill', style: { padding: '0' } }, h('div', { class: 'row-t small' }, x.title), h('div', { class: 'row-s' }, fd(x.t, true) + (x.err ? ' · ' + x.err : ''))), h('span', { class: 'badge ' + ({ done: 'ok', failed: 'err', cancelled: 'warn' }[x.status] || '') }, t('st_' + x.status))))));
  }
  draw(); Q.subs.push(draw);
  return { title: t('queue'), el, onLeave() { const i = Q.subs.indexOf(draw); if (i >= 0) Q.subs.splice(i, 1); } };
}

// ---------------------------------------------------------------- registry
export const TOOLS = {
  analyzer: { icon: 'chart', color: 'var(--primary)', title: 'tool_analyzer', desc: 'tool_analyzer_d', group: 'g_storage', open: analyzerScreen },
  large: { icon: 'layers', color: 'var(--warn)', title: 'tool_large', desc: 'tool_large_d', group: 'g_storage', open: largeScreen },
  cleaner: { icon: 'clean', color: 'var(--ok)', title: 'tool_cleaner', desc: 'tool_cleaner_d', group: 'g_storage', open: cleanerScreen },
  forecast: { icon: 'trend', color: '#0E7490', title: 'tool_forecast', desc: 'tool_forecast_d', group: 'g_storage', open: forecastScreen },
  dupes: { icon: 'copy', color: 'var(--purple)', title: 'tool_dupes', desc: 'tool_dupes_d', group: 'g_find', open: dupesScreen },
  similar: { icon: 'image', color: 'var(--c-image)', title: 'tool_similar', desc: 'tool_similar_d', group: 'g_find', open: similarScreen },
  search: { icon: 'search', color: 'var(--electric)', title: 'search', desc: 'tool_search_d', group: 'g_find', open: () => hooks.search() },
  archive: { icon: 'archive', color: 'var(--c-archive)', title: 'tool_archive', desc: 'tool_archive_d', group: 'g_files', open: () => archiveScreen() },
  rename: { icon: 'edit', color: '#3B5B8C', title: 'tool_rename', desc: 'tool_rename_d', group: 'g_files', open: () => renameScreen() },
  organizer: { icon: 'layers', color: '#0E9F6E', title: 'tool_organizer', desc: 'tool_organizer_d', group: 'g_files', open: () => organizerScreen() },
  hash: { icon: 'hash', color: '#5B6B8C', title: 'tool_hash', desc: 'tool_hash_d', group: 'g_verify', open: () => hashScreen() },
  compare: { icon: 'compare', color: '#5B6B8C', title: 'tool_compare', desc: 'tool_compare_d', group: 'g_verify', open: () => compareScreen() },
  images: { icon: 'image', color: 'var(--c-image)', title: 'cat_image', desc: 'tool_images_d', group: 'g_media', open: () => categoryScreen('image', t('cat_image')) },
  videos: { icon: 'video', color: 'var(--c-video)', title: 'cat_video', desc: 'tool_videos_d', group: 'g_media', open: () => categoryScreen('video', t('cat_video')) },
  audio: { icon: 'audio', color: 'var(--c-audio)', title: 'cat_audio', desc: 'tool_audio_d', group: 'g_media', open: () => categoryScreen('audio', t('cat_audio')) },
  docs: { icon: 'doc', color: 'var(--c-doc)', title: 'cat_doc', desc: 'tool_docs_d', group: 'g_media', open: () => categoryScreen('doc', t('cat_doc')) },
  downloads: { icon: 'download', color: '#2563EB', title: 'tool_downloads', desc: 'tool_downloads_d', group: 'g_media', open: () => categoryScreen('downloads', t('tool_downloads')) },
  apk: { icon: 'apk', color: 'var(--c-apk)', title: 'tool_apk', desc: 'tool_apk_d', group: 'g_media', open: apkScreen },
  vault: { icon: 'lock', color: '#1E3A8A', title: 'tool_vault', desc: 'tool_vault_d', group: 'g_private', open: () => vaultScreen() },
  queue: { icon: 'list', color: '#64748B', title: 'queue', desc: 'tool_queue_d', group: 'g_private', open: queueScreen }
};
export function toolsScreen() {
  const el = h('div', { class: 'pad' });
  const groups = ['g_storage', 'g_find', 'g_files', 'g_verify', 'g_media', 'g_private'];
  function draw() {
    clear(el);
    groups.forEach((gk) => {
      el.appendChild(h('div', { class: 'sec' }, t(gk)));
      el.appendChild(h('div', { class: 'tcards' }, Object.keys(TOOLS).filter((id) => TOOLS[id].group === gk).map((id) => { const T = TOOLS[id]; return h('button', { class: 'tcard', onclick: () => nav.push(T.open()) }, h('div', { class: 'ico', style: { background: T.color } }, ic(T.icon, 22)), h('b', null, t(T.title)), h('span', null, t(T.desc))); })));
    });
  }
  draw();
  return { title: t('tools'), tab: 'tools', tabRoot: true, el, onShow: draw };
}
export function toolSheetEdit(done) {
  const pinned = new Set(S.prefs.pinned);
  const body = h('div', { class: 'rows' }, Object.keys(TOOLS).map((id) => { const row = h('div', { class: 'row', onclick: () => { if (pinned.has(id)) pinned.delete(id); else pinned.add(id); row.querySelector('.chk').classList.toggle('on'); } }, h('div', { class: 'ico sm', style: { background: TOOLS[id].color } }, ic(TOOLS[id].icon, 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, t(TOOLS[id].title))), h('div', { class: 'chk always' + (pinned.has(id) ? ' on' : '') }, ic('check', 14))); return row; }));
  modal({ title: t('edit_quick'), body, dismissValue: false, actions: [{ label: t('cancel'), kind: 'ghost', value: false }, { label: t('save'), kind: 'primary', value: true }] }).then((ok) => { if (ok) { S.prefs.pinned = Object.keys(TOOLS).filter((id) => pinned.has(id)); save('prefs'); done(); } });
}
