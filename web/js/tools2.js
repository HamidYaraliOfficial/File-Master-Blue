// tools2.js - archive (ZIP create/extract), checksum, compare, batch rename, organizer, private vault.
import { S, save, t, h, ic, clear, rpc, toast, modal, confirmBox, promptBox, sheet, bigSheet, enqueue, jobRpc, ensureIndex, mkEntry, fb, fd, nf, dg, fileIcon, empty, btn, errText, nav, markStale, progressView, cancelJob, sw, copyText, isText, extOf, CATS, contentUrl, mapProg, Q } from './core.js';
import { hooks, addLocation, folderPicker, fileList, selBar, doTransfer, doDelete } from './fm.js';

const entryFromPick = (r) => mkEntry([r.uri, r.name, r.mime || '', r.size, r.mtime || 0, '', 0, r.name], 0);
async function pickOne(mimes) { try { const r = await rpc('pickFiles', { multiple: false, mimes }); return r.length ? entryFromPick(r[0]) : null; } catch (e) { if (e.message !== 'cancelled') toast(errText(e)); return null; } }
function track(promise, pv) { const j = promise.job; if (!j) return; const f = () => pv.set(j.progress, j.msg); Q.subs.push(f); const rm = () => { const i = Q.subs.indexOf(f); if (i >= 0) Q.subs.splice(i, 1); }; promise.then(rm, rm); }
const row = (k, v, cls) => h('div', { class: 'kv' }, h('span', null, k), h('span', { class: cls || '', dir: 'auto' }, v));

// ---------------------------------------------------------------- Archive: create / extract ZIP
export function archiveScreen(opt) {
  opt = opt || {};
  let tab = opt.zip ? 'extract' : 'create';
  const srcs = (opt.items || []).slice(); let dest = null; let name = srcs.length === 1 ? srcs[0].n.replace(/\.[^.]+$/, '') : 'archive'; let level = 6;
  let zip = opt.zip || null; let listing = null; let dest2 = null; let subfolder = true; let only = null;
  const el = h('div', { class: 'pad vs12' }); const seg = h('div', { class: 'seg' }); const body = h('div', { class: 'vs12' });
  el.appendChild(seg); el.appendChild(body);

  function create() {
    const files = srcs.filter((s) => !s.d); const total = files.reduce((a, f) => a + Math.max(0, f.s), 0);
    body.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('zip_info')));
    body.appendChild(h('div', { class: 'card vs8' }, h('div', { class: 'flex between' }, h('b', null, t('sources')), h('div', { class: 'flex hs8' },
      btn(t('add_files'), async () => { try { const r = await rpc('pickFiles', { multiple: true }); r.forEach((x) => { if (!srcs.some((s) => s.u === x.uri)) srcs.push(entryFromPick(x)); }); draw(); } catch (e) { if (e.message !== 'cancelled') toast(errText(e)); } }, 'sm', 'plus'),
      btn(t('add_folder_short'), async () => { const f = await folderPicker(t('choose_folder')); if (f && !srcs.some((s) => s.u === f.uri)) { srcs.push(mkEntry([f.uri, f.name, 'vnd.android.document/directory', -1, 0, '', 1, f.name], 0)); draw(); } }, 'sm', 'folder'))),
      srcs.length ? h('div', { class: 'rows' }, srcs.map((s, i) => h('div', { class: 'row', style: { minHeight: '46px' } }, fileIcon(s, 'sm'), h('div', { class: 'fill' }, h('div', { class: 'row-t ell small', dir: 'auto' }, s.n), h('div', { class: 'row-s' }, s.d ? t('folder') : fb(s.s))), h('button', { class: 'hdr-btn', style: { color: 'var(--text2)', width: '36px', height: '36px' }, onclick: () => { srcs.splice(i, 1); draw(); } }, ic('close', 18))))) : h('div', { class: 'small muted' }, t('zip_none'))));
    body.appendChild(h('div', { class: 'card vs12' }, h('label', { class: 'field' }, h('span', null, t('archive_name')), h('input', { class: 'input', value: name, dir: 'auto', oninput: (ev) => { name = ev.target.value; } })),
      h('div', null, h('div', { class: 'small muted', style: { marginBottom: '4px' } }, t('level')), h('div', { class: 'seg' }, [[0, 'lv_store'], [1, 'lv_fast'], [6, 'lv_normal'], [9, 'lv_max']].map((o) => h('button', { class: level === o[0] ? 'on' : '', onclick: () => { level = o[0]; draw(); } }, t(o[1]))))),
      h('div', { class: 'flex between' }, h('div', { class: 'fill' }, h('div', { class: 'small muted' }, t('output_folder')), h('div', { class: 'small ell ltr', dir: 'auto' }, dest ? dest.name : t('not_chosen'))), btn(t('choose'), async () => { const d = await folderPicker(t('output_folder')); if (d) { dest = d; draw(); } }, 'sm'))));
    body.appendChild(h('div', { class: 'card flat' }, row(t('items'), nf(srcs.length)), row(t('size_known'), fb(total) + (srcs.some((s) => s.d) ? ' +' : '')), row(t('space_needed'), '≤ ' + fb(total)), row(t('level'), t({ 0: 'lv_store', 1: 'lv_fast', 6: 'lv_normal', 9: 'lv_max' }[level])), row(t('originals'), t('kept'), 'ok')));
    const go = btn(t('create_zip'), async () => {
      const pv = progressView(); out.appendChild(pv.el); go.disabled = true;
      const p = enqueue(t('job_zip', { n: nf(srcs.length) }), 'zip', (upd, job) => jobRpc(job, upd, 'zip', { uris: srcs.map((s) => s.u), dest: dest.uri, name: name || 'archive', level }));
      track(p, pv);
      try { const r = await p; markStale(); clear(out); const red = r.original > 0 ? Math.max(0, Math.round((1 - r.size / r.original) * 100)) : 0;
        out.appendChild(h('div', { class: 'card okb vs8' }, h('b', { class: 'ok' }, t('zip_done')), row(t('name'), r.name, 'ltr'), row(t('orig_size'), fb(r.original)), row(t('final_size'), fb(r.size)), row(t('reduction'), dg(red) + '%'), row(t('files'), nf(r.files)))); } catch (e) { clear(out); out.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), errText(e))); go.disabled = false; }
    }, 'primary block', 'archive');
    go.disabled = !srcs.length || !dest; const out = h('div'); body.appendChild(go); body.appendChild(out);
    if (!dest) body.appendChild(h('div', { class: 'tiny muted' }, t('zip_need_dest')));
  }

  async function load(entry) {
    zip = entry; listing = null; only = null; draw();
    const pv = progressView(); body.appendChild(pv.el);
    const p = enqueue(t('job_inspect'), 'inspect', (upd, job) => jobRpc(job, upd, 'zipList', { uri: entry.u }));
    track(p, pv);
    try { listing = await p; } catch (e) { listing = { error: errText(e), entries: [] }; }
    draw();
  }
  function extract() {
    body.appendChild(btn(zip ? t('choose_other_zip') : t('choose_zip'), async () => { const e = await pickOne(['application/zip', 'application/x-zip-compressed']); if (e) load(e); }, zip ? 'ghost block' : 'primary block', 'archive'));
    if (!zip) { body.appendChild(h('div', { class: 'small muted' }, t('zip_formats'))); return; }
    body.appendChild(h('div', { class: 'card flat' }, row(t('name'), zip.n, 'ltr'), row(t('size'), fb(zip.s))));
    if (!listing) return;
    if (listing.error) { body.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), t('zip_bad') + ' (' + listing.error + ')')); return; }
    const L = listing; const names = L.entries.filter((e) => !e.dir && !e.unsafe).map((e) => e.name);
    if (!only) only = new Set(names);
    if (L.bomb) { body.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), t('zip_bomb'))); return; }
    if (L.unsafe) body.appendChild(h('div', { class: 'banner warn' }, ic('warn', 20), t('zip_unsafe', { n: nf(L.unsafe) })));
    if (L.executables) body.appendChild(h('div', { class: 'banner warn' }, ic('warn', 20), t('zip_exec', { n: nf(L.executables) })));
    const dev = S.device && S.device.volumes && S.device.volumes[0]; const need = L.total;
    if (dev && need > dev.free) body.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), t('zip_space', { need: fb(need), free: fb(dev.free) })));
    body.appendChild(h('div', { class: 'card flat' }, row(t('files'), nf(L.entries.filter((e) => !e.dir).length)), row(t('unpacked'), fb(L.total)), row(t('ratio'), L.archiveSize > 0 ? dg((L.total / L.archiveSize).toFixed(1)) + '×' : '—')));
    body.appendChild(h('div', { class: 'flex between' }, h('b', null, t('contents')), h('div', { class: 'flex hs8' }, btn(t('select_all'), () => { only = new Set(names); draw(); }, 'ghost sm'), btn(t('select_none'), () => { only = new Set(); draw(); }, 'ghost sm'))));
    body.appendChild(h('div', { class: 'rows' }, L.entries.slice(0, 300).map((e) => h('div', { class: 'row', style: { minHeight: '44px' }, onclick: () => { if (e.dir || e.unsafe) return; if (only.has(e.name)) only.delete(e.name); else only.add(e.name); draw(); } }, e.dir || e.unsafe ? h('div', { style: { width: '22px' } }) : h('div', { class: 'chk always' + (only.has(e.name) ? ' on' : '') }, ic('check', 14)), h('div', { class: 'fill' }, h('div', { class: 'row-t small ell ltr', dir: 'auto' }, e.name), h('div', { class: 'row-s' }, e.dir ? t('folder') : fb(e.size) + (e.exec ? ' · ' + t('executable') : '') + (e.unsafe ? ' · ' + t('blocked') : ''))), e.unsafe ? h('span', { class: 'badge err' }, t('blocked')) : null))));
    if (L.entries.length > 300) body.appendChild(h('div', { class: 'small muted' }, t('showing_first', { n: nf(300) })));
    body.appendChild(h('div', { class: 'card vs8' }, h('div', { class: 'flex between' }, h('span', { class: 'small' }, t('into_new_folder')), sw(subfolder, (v) => { subfolder = v; })),
      h('div', { class: 'flex between' }, h('div', { class: 'fill' }, h('div', { class: 'small muted' }, t('destination')), h('div', { class: 'small ell ltr', dir: 'auto' }, dest2 ? dest2.name : t('not_chosen'))), btn(t('choose'), async () => { const d = await folderPicker(t('destination')); if (d) { dest2 = d; draw(); } }, 'sm'))));
    const out = h('div'); const go = btn(t('extract_n', { n: nf(only.size) }), async () => {
      const pv = progressView(); out.appendChild(pv.el); go.disabled = true;
      const all = only.size === names.length;
      const p = enqueue(t('job_unzip'), 'unzip', (upd, job) => jobRpc(job, upd, 'unzip', { uri: zip.u, dest: dest2.uri, subfolder, only: all ? undefined : Array.from(only) }));
      track(p, pv);
      try { const r = await p; markStale(); clear(out); out.appendChild(h('div', { class: 'card okb vs8' }, h('b', { class: 'ok' }, t('unzip_done')), row(t('extracted'), nf(r.extracted)), row(t('size'), fb(r.bytes)), r.blocked ? row(t('blocked'), nf(r.blocked), 'dangerc') : null, r.executables ? row(t('executable'), nf(r.executables) + ' · ' + t('not_run')) : null, r.folder ? row(t('folder'), r.folder, 'ltr') : null)); }
      catch (e) { clear(out); out.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), errText(e))); go.disabled = false; }
    }, 'primary block', 'archive');
    go.disabled = !dest2 || !only.size; body.appendChild(go); body.appendChild(out);
  }
  function draw() {
    clear(seg); [['create', t('zip_create')], ['extract', t('zip_extract')]].forEach((k) => seg.appendChild(h('button', { class: tab === k[0] ? 'on' : '', onclick: () => { tab = k[0]; draw(); } }, k[1])));
    clear(body); if (tab === 'create') create(); else extract();
  }
  draw(); if (opt.zip && !listing) load(opt.zip);
  return { title: t('tool_archive'), el };
}
hooks.compress = (items) => nav.push(archiveScreen({ items }));
hooks.extract = (e) => nav.push(archiveScreen({ zip: e }));

// ---------------------------------------------------------------- Checksum / integrity
export function hashScreen(entry) {
  let f = entry || null; const el = h('div', { class: 'pad vs12' });
  const ALGOS = ['MD5', 'SHA-1', 'SHA-256']; let res = null; let expected = '';
  function draw() {
    clear(el);
    el.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('hash_info')));
    el.appendChild(btn(f ? t('choose_other_file') : t('choose_file'), async () => { const e = await pickOne(); if (e) { f = e; res = null; draw(); compute(); } }, f ? 'ghost block' : 'primary block', 'file'));
    if (!f) return;
    el.appendChild(h('div', { class: 'card flat' }, row(t('name'), f.n, 'ltr'), row(t('size'), fb(f.s))));
    if (!res) { if (!f.computing) { f.computing = true; compute(); } return; }
    if (res.error) { el.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), res.error)); return; }
    el.appendChild(h('div', { class: 'card vs12' }, ALGOS.map((a) => h('div', null, h('div', { class: 'flex between small muted' }, h('span', null, a), h('button', { class: 'small', style: { color: 'var(--primary)' }, onclick: () => copyText(res.hashes[a]) }, t('copy'))), h('div', { class: 'ltr small', style: { wordBreak: 'break-all', fontFamily: 'monospace' } }, res.hashes[a])))));
    const verdict = h('div');
    function check(v) {
      clear(verdict); v = v.trim().toLowerCase().replace(/\s+/g, ''); if (!v) return;
      const algo = { 32: 'MD5', 40: 'SHA-1', 64: 'SHA-256' }[v.length];
      if (!algo) { verdict.appendChild(h('div', { class: 'banner warn small' }, ic('warn', 18), t('hash_len'))); return; }
      const ok = res.hashes[algo] === v;
      verdict.appendChild(h('div', { class: 'banner ' + (ok ? 'okb' : 'err') }, ic(ok ? 'check' : 'warn', 20), ok ? t('hash_match', { a: algo }) : t('hash_mismatch', { a: algo })));
    }
    el.appendChild(h('label', { class: 'field' }, h('span', null, t('verify_against')), h('input', { class: 'input ltr', placeholder: t('paste_hash'), value: expected, oninput: (ev) => { expected = ev.target.value; check(expected); } })));
    el.appendChild(verdict); check(expected);
  }
  async function compute() {
    if (!f) return; const pv = progressView(); el.appendChild(pv.el);
    const p = enqueue(t('job_hash', { n: f.n }), 'hash', (upd, job) => jobRpc(job, upd, 'hash', { uri: f.u, algos: ALGOS }));
    track(p, pv);
    try { const r = await p; res = { hashes: r.hashes }; } catch (e) { res = { error: errText(e) }; }
    draw();
  }
  draw();
  return { title: t('tool_hash'), el };
}
hooks.hash = (e) => nav.push(hashScreen(e));

// ---------------------------------------------------------------- Compare two files
function lineDiff(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  if (A.length * B.length > 4000000) return null;
  const n = A.length, m = B.length; const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push([' ', A[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(['-', A[i++]]); } else out.push(['+', B[j++]]); }
  while (i < n) out.push(['-', A[i++]]); while (j < m) out.push(['+', B[j++]]);
  return out;
}
export function compareScreen() {
  let A = null, B = null; const el = h('div', { class: 'pad vs12' });
  function draw() {
    clear(el);
    const pickBtn = (which, f) => h('div', { class: 'card flat flex' }, h('div', { class: 'fill' }, h('div', { class: 'tiny muted' }, which), h('div', { class: 'small ell ltr', dir: 'auto' }, f ? f.n : t('not_chosen'))), btn(t('choose'), async () => { const e = await pickOne(); if (e) { if (which === 'A') A = e; else B = e; draw(); } }, 'sm'));
    el.appendChild(pickBtn('A', A)); el.appendChild(pickBtn('B', B));
    const go = btn(t('compare_now'), run, 'primary block', 'compare'); go.disabled = !A || !B; el.appendChild(go);
  }
  async function run() {
    const out = h('div', { class: 'vs12' }); el.appendChild(out); const pv = progressView(); out.appendChild(pv.el);
    const p = enqueue(t('job_compare'), 'compare', async (upd, job) => { const ha = await jobRpc(job, upd, 'hash', { uri: A.u, algos: ['SHA-256'] }); const hb = await jobRpc(job, upd, 'hash', { uri: B.u, algos: ['SHA-256'] }); return [ha.hashes['SHA-256'], hb.hashes['SHA-256']]; });
    track(p, pv);
    try {
      const [ha, hb] = await p; clear(out); const same = ha === hb;
      out.appendChild(h('div', { class: 'banner ' + (same ? 'okb' : 'warn') }, ic(same ? 'check' : 'warn', 20), same ? t('cmp_same') : t('cmp_diff')));
      out.appendChild(h('table', { class: 't card' }, h('tr', null, h('th'), h('th', null, 'A'), h('th', null, 'B')), [[t('name'), A.n, B.n, A.n === B.n], [t('size'), fb(A.s), fb(B.s), A.s === B.s], [t('modified'), fd(A.t, true), fd(B.t, true), A.t === B.t], ['SHA-256', ha.slice(0, 16) + '…', hb.slice(0, 16) + '…', same]].map((r) => h('tr', null, h('td', null, r[0]), h('td', { dir: 'auto', class: r[3] ? '' : 'warnc' }, r[1]), h('td', { dir: 'auto', class: r[3] ? '' : 'warnc' }, r[2])))));
      if (A.c === 'image' && B.c === 'image') out.appendChild(h('div', { class: 'pair' }, [A, B].map((f) => h('img', { src: contentUrl(f.u), alt: '' }))));
      else if (isText(A) && isText(B) && !same) {
        const [ta, tb] = await Promise.all([rpc('text', { uri: A.u, max: 200000 }), rpc('text', { uri: B.u, max: 200000 })]);
        if (ta.binary || tb.binary) return;
        const d = lineDiff(ta.text, tb.text);
        if (!d) out.appendChild(h('div', { class: 'banner warn small' }, ic('warn', 18), t('cmp_too_big')));
        else { const changes = d.filter((x) => x[0] !== ' ').length; out.appendChild(h('div', { class: 'small muted' }, t('cmp_changes', { n: nf(changes) }))); out.appendChild(h('div', { class: 'code diff', style: { maxHeight: '50vh', borderRadius: '12px' } }, d.filter((x, i) => x[0] !== ' ' || (d[i - 1] && d[i - 1][0] !== ' ') || (d[i + 1] && d[i + 1][0] !== ' ')).slice(0, 600).map((x) => h('div', { class: 'ln ' + (x[0] === '+' ? 'a' : x[0] === '-' ? 'd' : '') }, h('span', { class: 'no' }, x[0]), h('span', { class: 'tx', dir: 'auto' }, x[1]))))); }
      }
    } catch (e) { clear(out); out.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), errText(e))); }
  }
  draw();
  return { title: t('tool_compare'), el };
}

// ---------------------------------------------------------------- Batch rename (preview first)
export function renameScreen(items) {
  const el = h('div', { class: 'pad vs12' }); let files = items ? items.slice() : null; let existing = new Set(); const sel = new Set(files ? files.map((f) => f.u) : []);
  const o = { find: '', repl: '', prefix: '', suffix: '', num: false, start: 1, pad: 2, date: 'none', cas: 'none', trim: false, tpl: '' };
  const pad2 = (n, p) => String(n).padStart(p, '0');
  function newName(f, i) {
    const dot = f.n.lastIndexOf('.'); let base = dot > 0 ? f.n.slice(0, dot) : f.n; const ext = dot > 0 ? f.n.slice(dot) : '';
    if (o.trim) base = base.replace(/\s+/g, ' ').trim();
    if (o.find) base = base.split(o.find).join(o.repl);
    if (o.cas === 'lower') base = base.toLowerCase(); else if (o.cas === 'upper') base = base.toUpperCase(); else if (o.cas === 'title') base = base.toLowerCase().replace(/(^|[\s_\-.])(\S)/g, (m, a, b) => a + b.toUpperCase());
    const d = new Date(f.t || Date.now()); const ds = d.getFullYear() + pad2(d.getMonth() + 1, 2) + pad2(d.getDate(), 2); const n = pad2(o.start + i, o.pad);
    if (o.tpl) return o.tpl.split('{name}').join(base).split('{n}').join(n).split('{date}').join(ds).split('{ext}').join(ext.slice(1)) + (o.tpl.indexOf('{ext}') >= 0 ? '' : ext);
    let r = o.prefix + base + o.suffix;
    if (o.date === 'prefix') r = ds + '_' + r; else if (o.date === 'suffix') r = r + '_' + ds;
    if (o.num) r = r + '_' + n;
    return r + ext;
  }
  async function init() {
    if (!files) { const d = await folderPicker(t('choose_folder')); if (!d) { nav.pop(); return; } try { files = (await rpc('list', { uri: d.uri })).map((r) => mkEntry(r, 0)).filter((e) => !e.d); files.forEach((f) => sel.add(f.u)); } catch (e) { toast(errText(e)); files = []; } }
    if (files.length) { try { const par = files[0].p || ''; if (par) existing = new Set((await rpc('list', { uri: par })).map((r) => r[1])); } catch (e) { /* conflict check limited to chosen items */ } }
    draw();
  }
  const input = (label, key, extra) => h('label', { class: 'field' }, h('span', null, label), h('input', Object.assign({ class: 'input', value: o[key], dir: 'auto', oninput: (ev) => { o[key] = extra && extra.type === 'number' ? +ev.target.value : ev.target.value; preview(); } }, extra || {})));
  const pv = h('div');
  function preview() {
    clear(pv); const chosen = files.filter((f) => sel.has(f.u)); const news = chosen.map(newName); const others = new Set(Array.from(existing)); chosen.forEach((f) => others.delete(f.n));
    const seen = {}; news.forEach((n) => { seen[n] = (seen[n] || 0) + 1; });
    let bad = 0, changed = 0;
    const rows = chosen.map((f, i) => { const nn = news[i]; const same = nn === f.n; const err = nn.length === 0 || /[\/\\:*?"<>|]/.test(nn) ? t('rn_invalid') : seen[nn] > 1 ? t('rn_dup') : others.has(nn) ? t('rn_exists') : ''; if (!same) changed++; if (err && !same) bad++;
      return h('div', { class: 'row', style: { minHeight: '46px', padding: '4px 0' } }, h('div', { class: 'fill', style: { padding: 0 } }, h('div', { class: 'row-s ell ltr', dir: 'auto' }, f.n), h('div', { class: 'row-t small ell ltr', dir: 'auto', style: { color: err && !same ? 'var(--danger)' : same ? 'var(--text2)' : 'var(--ok)' } }, '→ ' + nn)), err && !same ? h('span', { class: 'badge err' }, err) : null); });
    pv.appendChild(h('div', { class: 'sec' }, t('preview'), h('small', null, t('rn_summary', { c: nf(changed), b: nf(bad) }))));
    pv.appendChild(h('div', { class: 'rows' }, rows.slice(0, 200)));
    const go = btn(t('rn_apply', { n: nf(changed) }), async () => {
      if (!(await confirmBox(t('rename'), t('rn_confirm', { n: nf(changed) }), t('rename')))) return;
      const todo = chosen.map((f, i) => [f, news[i]]).filter((x) => x[0].n !== x[1]);
      const p = enqueue(t('job_rename', { n: nf(todo.length) }), 'rename', async (upd, job) => { let ok = 0, fail = 0; for (let i = 0; i < todo.length; i++) { if (job.cancelled) throw new Error('cancelled'); upd(i / todo.length, todo[i][1]); try { await rpc('rename', { uri: todo[i][0].u, name: todo[i][1] }); ok++; } catch (e) { fail++; } } return { ok, fail }; });
      try { const r = await p; markStale(); toast(t('rn_done', { n: nf(r.ok) }) + (r.fail ? ' · ' + t('some_failed', { n: nf(r.fail) }) : '')); nav.pop(); } catch (e) { toast(errText(e)); }
    }, 'primary block', 'edit');
    go.disabled = bad > 0 || changed === 0; pv.appendChild(go);
  }
  function draw() {
    clear(el);
    if (!files.length) { el.appendChild(empty('file', t('none'))); return; }
    el.appendChild(h('div', { class: 'card vs8' }, h('div', { class: 'flex between' }, h('b', null, t('files_n', { n: nf(sel.size) + ' / ' + nf(files.length) })), btn(sel.size === files.length ? t('select_none') : t('select_all'), () => { if (sel.size === files.length) sel.clear(); else files.forEach((f) => sel.add(f.u)); draw(); }, 'ghost sm')),
      input(t('rn_find'), 'find'), input(t('rn_repl'), 'repl'), input(t('rn_prefix'), 'prefix'), input(t('rn_suffix'), 'suffix'), input(t('rn_template'), 'tpl', { placeholder: '{name}_{n}  {date}  {ext}' }),
      h('div', { class: 'flex between' }, h('span', { class: 'small' }, t('rn_number')), sw(o.num, (v) => { o.num = v; preview(); })),
      h('div', { class: 'flex hs8' }, input(t('rn_start'), 'start', { type: 'number' }), input(t('rn_pad'), 'pad', { type: 'number' })),
      h('div', null, h('div', { class: 'small muted' }, t('rn_date')), h('div', { class: 'seg' }, ['none', 'prefix', 'suffix'].map((k) => h('button', { class: o.date === k ? 'on' : '', onclick: () => { o.date = k; draw(); } }, t('rn_d_' + k))))),
      h('div', null, h('div', { class: 'small muted' }, t('rn_case')), h('div', { class: 'seg' }, ['none', 'lower', 'upper', 'title'].map((k) => h('button', { class: o.cas === k ? 'on' : '', onclick: () => { o.cas = k; draw(); } }, t('rn_c_' + k))))),
      h('div', { class: 'flex between' }, h('span', { class: 'small' }, t('rn_trim')), sw(o.trim, (v) => { o.trim = v; preview(); }))));
    el.appendChild(h('div', { class: 'rows' }, files.slice(0, 200).map((f) => h('div', { class: 'row', style: { minHeight: '44px' }, onclick: () => { if (sel.has(f.u)) sel.delete(f.u); else sel.add(f.u); draw(); } }, h('div', { class: 'chk always' + (sel.has(f.u) ? ' on' : '') }, ic('check', 14)), h('div', { class: 'fill small ell ltr', dir: 'auto' }, f.n)))));
    el.appendChild(pv); preview();
  }
  init();
  return { title: t('tool_rename'), el };
}
hooks.batchRename = (items) => nav.push(renameScreen(items.filter((i) => !i.d)));

// ---------------------------------------------------------------- Auto organizer + smart folders (preview before anything moves)
function formModal(title, fields, init) {
  const v = Object.assign({}, init); const body = h('div');
  fields.forEach((f) => {
    if (f.type === 'select') body.appendChild(h('label', { class: 'field' }, h('span', null, f.label), h('select', { class: 'select', onchange: (ev) => { v[f.key] = ev.target.value; } }, f.options.map((o) => h('option', { value: o[0], selected: v[f.key] === o[0] }, o[1])))));
    else body.appendChild(h('label', { class: 'field' }, h('span', null, f.label), h('input', { class: 'input', value: v[f.key] == null ? '' : v[f.key], dir: 'auto', placeholder: f.ph || '', oninput: (ev) => { v[f.key] = ev.target.value; } })));
  });
  return modal({ title, body, dismissValue: null, actions: [{ label: t('cancel'), kind: 'ghost', value: null }, { label: t('save'), kind: 'primary', value: 'ok' }] }).then((r) => (r === 'ok' ? v : null));
}
const catOptions = () => [['', t('cat_all')]].concat(CATS.filter((c) => c !== 'other').map((c) => [c, t('cat_' + c)]));
function ruleMatch(r, f) {
  if (r.cat && f.c !== r.cat) return false;
  if (r.exts && r.exts.toLowerCase().replace(/\./g, '').split(/[ ,]+/).filter(Boolean).indexOf(f.x) < 0) return false;
  if (r.contains && f.n.toLowerCase().indexOf(r.contains.toLowerCase()) < 0) return false;
  return !!(r.cat || r.exts || r.contains);
}
export function smartFolderScreen(sf) {
  const el = h('div', { class: 'pad' });
  const days = +sf.days || 0, mn = +sf.min || 0, mx = +sf.max || Infinity;
  const list = (S.index ? S.index.files : []).filter((f) => (!sf.cat || f.c === sf.cat) && (!sf.ext || sf.ext.toLowerCase().replace(/\./g, '').split(/[ ,]+/).indexOf(f.x) >= 0) && (!sf.contains || f.n.toLowerCase().indexOf(sf.contains.toLowerCase()) >= 0) && f.s >= mn * 1048576 && f.s <= mx * 1048576 && (!days || f.t > Date.now() - days * 86400000)).sort((a, b) => b.t - a.t).slice(0, 2000);
  el.appendChild(h('div', { class: 'small muted', style: { marginBottom: '8px' } }, t('smart_virtual', { n: nf(list.length) })));
  const sel = new Set(); const foot = h('div'); const selB = selBar(sel, () => list.filter((f) => sel.has(f.u)), { onChanged() { markStale(); } });
  el.appendChild(fileList({ items: list, view: 'list', sel, showPath: true, onOpen: (e) => nav.push(hooks.preview(e, list)), onSel: () => selB.sync() }).el); foot.appendChild(selB.el);
  return { title: sf.name, el, foot };
}
export function organizerScreen() {
  let tab = 'rules'; const el = h('div', { class: 'pad vs12' }); const seg = h('div', { class: 'seg' }); const body = h('div', { class: 'vs12' }); el.appendChild(seg); el.appendChild(body);
  const needIndex = async () => { if (!S.locs.length) { await addLocation(); } if (!S.locs.length) return false; try { await ensureIndex(); return true; } catch (e) { toast(errText(e)); return false; } };
  async function addRule(existing, idx) {
    const v = await formModal(t('org_rule'), [{ key: 'name', label: t('name') }, { key: 'cat', label: t('org_cat'), type: 'select', options: catOptions() }, { key: 'exts', label: t('org_exts'), ph: 'pdf, docx' }, { key: 'contains', label: t('org_contains') }], existing || { name: '', cat: '', exts: '', contains: '' });
    if (!v) return; if (!v.cat && !v.exts && !v.contains) { toast(t('org_need_cond')); return; }
    const d = (existing && existing.destUri && (await confirmBox(t('org_dest'), t('org_keep_dest', { n: existing.destName }), t('keep'))))
      ? { uri: existing.destUri, name: existing.destName } : await folderPicker(t('org_dest'));
    if (!d) return; const rule = { id: existing ? existing.id : Date.now(), name: v.name || t('org_rule'), cat: v.cat, exts: v.exts, contains: v.contains, destUri: d.uri, destName: d.name };
    if (existing) S.rules[idx] = rule; else S.rules.push(rule); save('rules'); draw();
  }
  async function preview() {
    if (!S.rules.length) { toast(t('org_no_rules')); return; } if (!(await needIndex())) return;
    const plan = new Map(); const moves = [];
    S.index.files.forEach((f) => { for (const r of S.rules) { if (ruleMatch(r, f)) { if (f.p !== r.destUri) { moves.push([f, r]); } break; } } });
    if (!moves.length) { toast(t('org_nothing')); return; }
    moves.forEach(([f, r]) => { if (!plan.has(r.destUri)) plan.set(r.destUri, { rule: r, files: [] }); plan.get(r.destUri).files.push(f); });
    const body2 = h('div', { class: 'vs8' }, h('div', { class: 'banner small' }, ic('info', 18), t('org_preview_note')), Array.from(plan.values()).map((p) => h('div', { class: 'card flat' }, h('b', { class: 'small' }, p.rule.name + ' → ' + p.rule.destName + ' (' + nf(p.files.length) + ')'), p.files.slice(0, 8).map((f) => h('div', { class: 'row-s ell ltr', dir: 'auto' }, f.path)), p.files.length > 8 ? h('div', { class: 'tiny muted' }, t('and_more', { n: nf(p.files.length - 8) })) : null)));
    const ok = await modal({ title: t('org_preview', { n: nf(moves.length) }), body: body2, dismissValue: false, actions: [{ label: t('cancel'), kind: 'ghost', value: false }, { label: t('org_apply'), kind: 'primary', value: true }] });
    if (!ok) return;
    try {
      const r = await enqueue(t('job_organize', { n: nf(moves.length) }), 'move', async (upd, job) => { let done = 0, failed = 0; const groups = Array.from(plan.values()); for (const g of groups) { const res = await jobRpc(job, upd, 'move', { uris: g.files.map((f) => f.u), dest: g.rule.destUri, verify: S.prefs.verify }); done += res.ok; failed += res.failed.length; } return { done, failed }; });
      markStale(); toast(t('transfer_done', { n: nf(r.done) }) + (r.failed ? ' · ' + t('some_failed', { n: nf(r.failed) }) : ''));
    } catch (e) { toast(errText(e)); }
  }
  async function addSmart(existing, idx) {
    const v = await formModal(t('smart_new'), [{ key: 'name', label: t('name') }, { key: 'cat', label: t('org_cat'), type: 'select', options: catOptions() }, { key: 'ext', label: t('org_exts'), ph: 'png, pdf' }, { key: 'contains', label: t('org_contains') }, { key: 'min', label: t('min_mb') }, { key: 'max', label: t('max_mb') }, { key: 'days', label: t('smart_days') }], existing || { name: '', cat: '', ext: '', contains: '', min: '', max: '', days: '' });
    if (!v) return; v.id = existing ? existing.id : Date.now(); v.name = v.name || t('smart_folder'); if (existing) S.smart[idx] = v; else S.smart.push(v); save('smart'); draw();
  }
  function draw() {
    clear(seg); [['rules', t('org_tab_rules')], ['smart', t('org_tab_smart')]].forEach((k) => seg.appendChild(h('button', { class: tab === k[0] ? 'on' : '', onclick: () => { tab = k[0]; draw(); } }, k[1])));
    clear(body);
    if (tab === 'rules') {
      body.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('org_info')));
      body.appendChild(h('div', { class: 'rows' }, S.rules.map((r, i) => h('div', { class: 'row', onclick: () => sheet(r.name, [{ icon: 'edit', label: t('edit'), onClick: () => addRule(r, i) }, { icon: 'trash', label: t('delete'), danger: true, onClick: () => { S.rules.splice(i, 1); save('rules'); draw(); } }]) }, h('div', { class: 'ico sm light' }, ic('layers', 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, r.name), h('div', { class: 'row-s ell' }, [r.cat ? t('cat_' + r.cat) : '', r.exts, r.contains ? '"' + r.contains + '"' : ''].filter(Boolean).join(' · ') + ' → ' + r.destName))))));
      body.appendChild(btn(t('org_add_rule'), () => addRule(), 'ghost block', 'plus')); body.appendChild(btn(t('org_run_preview'), preview, 'primary block', 'search'));
    } else {
      body.appendChild(h('div', { class: 'banner small' }, ic('info', 18), t('smart_info')));
      body.appendChild(h('div', { class: 'rows' }, S.smart.map((s, i) => h('div', { class: 'row', onclick: async () => { if (await needIndex()) nav.push(smartFolderScreen(s)); } }, h('div', { class: 'ico sm', style: { background: 'var(--primary)' } }, ic('filter', 18)), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, s.name)),
        h('button', { class: 'hdr-btn', style: { color: 'var(--text2)' }, onclick: (ev) => { ev.stopPropagation(); sheet(s.name, [{ icon: 'edit', label: t('edit'), onClick: () => addSmart(s, i) }, { icon: 'trash', label: t('delete'), danger: true, onClick: () => { S.smart.splice(i, 1); save('smart'); draw(); } }]); } }, ic('more', 18))))));
      body.appendChild(btn(t('smart_new'), () => addSmart(), 'primary block', 'plus'));
    }
  }
  draw();
  return { title: t('tool_organizer'), el };
}

// ---------------------------------------------------------------- Private vault
export function vaultScreen() {
  const el = h('div', { class: 'pad vs12' }); let st = null; let items = [];
  const pw = (label, id) => h('label', { class: 'field' }, h('span', null, label), h('input', { class: 'input', type: 'password', id, autocomplete: 'off' }));
  async function refresh() { try { st = await rpc('vaultStatus', {}); if (st.unlocked) items = await rpc('vaultList', {}); } catch (e) { st = { error: errText(e) }; } draw(); }
  function draw() {
    clear(el);
    if (!st) { el.appendChild(h('div', { class: 'spinner' })); return; }
    if (st.error) { el.appendChild(h('div', { class: 'banner err' }, ic('warn', 20), st.error)); return; }
    if (!st.exists) {
      el.appendChild(h('div', { class: 'card vs12' }, h('div', { class: 'flex' }, h('div', { class: 'ico', style: { background: '#1E3A8A' } }, ic('lock')), h('b', { style: { padding: '0 12px' } }, t('vault_create'))), h('div', { class: 'small muted' }, t('vault_intro')), pw(t('password'), 'pw1'), pw(t('password_again'), 'pw2'),
        h('div', { class: 'banner warn small' }, ic('warn', 18), t('vault_warn')),
        btn(t('vault_create'), async () => { const a = document.getElementById('pw1').value, b = document.getElementById('pw2').value; if (a.length < 8) { toast(t('pw_short')); return; } if (a !== b) { toast(t('pw_mismatch')); return; } try { await rpc('vaultCreate', { pw: a }); await rpc('vaultUnlock', { pw: a }); await refresh(); } catch (e) { toast(errText(e)); } }, 'primary block', 'lock')));
      return;
    }
    if (!st.unlocked) {
      el.appendChild(h('div', { class: 'card vs12' }, h('div', { class: 'flex' }, h('div', { class: 'ico', style: { background: '#1E3A8A' } }, ic('lock')), h('b', { style: { padding: '0 12px' } }, t('vault_locked'))), pw(t('password'), 'pw0'),
        btn(t('unlock'), async () => { try { await rpc('vaultUnlock', { pw: document.getElementById('pw0').value }); await refresh(); } catch (e) { toast(/wrong/i.test(e.message) ? t('pw_wrong') : errText(e)); } }, 'primary block', 'unlock')));
      return;
    }
    const total = items.reduce((a, i) => a + i.size, 0);
    el.appendChild(h('div', { class: 'flex between' }, h('div', null, h('b', null, t('vault_open')), h('div', { class: 'small muted' }, t('files_n', { n: nf(items.length) }) + ' · ' + fb(total))), h('div', { class: 'flex hs8' }, btn(t('lock_now'), async () => { await rpc('vaultLock', {}); await refresh(); }, 'sm', 'lock'))));
    el.appendChild(btn(t('vault_add'), addFiles, 'primary block', 'plus'));
    if (!items.length) el.appendChild(empty('lock', t('vault_empty')));
    else el.appendChild(h('div', { class: 'rows' }, items.map((i) => { const e = mkEntry(['', i.name, i.mime, i.size, i.added, '', 0, i.name], 0); return h('div', { class: 'row', onclick: () => sheet(i.name, [{ icon: 'eye', label: t('vault_view'), onClick: () => nav.push(vaultView(i, e)) }, { icon: 'download', label: t('vault_export'), onClick: () => exportItem(i) }, { icon: 'trash', label: t('vault_delete'), sub: t('vault_delete_sub'), danger: true, onClick: () => del(i) }]) }, h('div', { class: 'ico', style: { background: 'var(--c-' + e.c + ')' } }, ic({ image: 'image', video: 'video', audio: 'audio', doc: 'doc', archive: 'archive', code: 'code' }[e.c] || 'file')), h('div', { class: 'fill' }, h('div', { class: 'row-t ell', dir: 'auto' }, i.name), h('div', { class: 'row-s' }, fb(i.size) + ' · ' + fd(i.added))), ic('more', 18)); })));
    el.appendChild(h('div', { class: 'banner small' }, ic('shield', 18), t('vault_notes')));
  }
  async function addFiles() {
    let r; try { r = await rpc('pickFiles', { multiple: true }); } catch (e) { if (e.message !== 'cancelled') toast(errText(e)); return; }
    let del = false; const body = h('div', { class: 'vs12' }, h('div', { class: 'small' }, t('vault_add_n', { n: nf(r.length) })), h('div', { class: 'flex between' }, h('span', { class: 'small' }, t('vault_del_orig')), sw(false, (v) => { del = v; })), h('div', { class: 'tiny muted' }, t('vault_del_orig_note')));
    if (!(await modal({ title: t('vault_add'), body, dismissValue: false, actions: [{ label: t('cancel'), kind: 'ghost', value: false }, { label: t('vault_import'), kind: 'primary', value: true }] }))) return;
    try { const res = await enqueue(t('job_vault_import', { n: nf(r.length) }), 'vault', (upd, job) => jobRpc(job, upd, 'vaultImport', { uris: r.map((x) => x.uri), deleteOriginal: del })); toast(t('vault_imported', { n: nf(res.ok) }) + (res.failed.length ? ' · ' + t('some_failed', { n: nf(res.failed.length) }) : '')); } catch (e) { toast(errText(e)); }
    refresh();
  }
  async function exportItem(i) { const d = await folderPicker(t('vault_export')); if (!d) return; try { await enqueue(t('job_vault_export'), 'vault', (upd, job) => jobRpc(job, upd, 'vaultExport', { id: i.id, dest: d.uri })); toast(t('vault_exported')); } catch (e) { toast(errText(e)); } }
  async function del(i) { if (!(await confirmBox(t('vault_delete'), t('vault_delete_q', { n: i.name }), t('delete'), true))) return; try { await rpc('vaultDelete', { ids: [i.id] }); await refresh(); } catch (e) { toast(errText(e)); } }
  rpc('secure', { on: true }).catch(() => {}); rpc('vaultAuto', { on: S.prefs.vaultAuto }).catch(() => {});
  refresh();
  return { title: t('tool_vault'), el, onLeave() { rpc('secure', { on: false }).catch(() => {}); }, onHide() { if (S.prefs.vaultAuto) { rpc('vaultLock', {}).then(() => { st = { exists: true, unlocked: false }; draw(); }).catch(() => {}); } } };
}
function vaultView(i, e) {
  const el = h('div', { class: 'pad vs12' }); const url = '/__v/?id=' + encodeURIComponent(i.id);
  if (e.c === 'image') el.appendChild(h('img', { class: 'media', alt: i.name, src: url }));
  else if (e.c === 'video') el.appendChild(h('video', { class: 'media', controls: true, playsinline: true, src: url }));
  else if (e.c === 'audio') el.appendChild(h('audio', { controls: true, src: url, style: { width: '100%' } }));
  else if (isText(e) && i.size < 1048576) { const box = h('div', { class: 'txt' }, '…'); el.appendChild(box); fetch(url).then((r) => r.text()).then((x) => { box.textContent = x; }).catch(() => { box.textContent = t('error_title'); }); }
  else el.appendChild(h('div', { class: 'banner' }, ic('info', 20), t('vault_no_view')));
  el.appendChild(h('div', { class: 'tiny muted' }, t('vault_mem_only')));
  return { title: i.name, el };
}
