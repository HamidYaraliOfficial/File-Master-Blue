// fm.js - shared file-manager pieces: folder picker, file list, actions, transfers, favorites.
import { S, save, t, h, ic, clear, rpc, toast, modal, confirmBox, promptBox, sheet, bigSheet, mount, enqueue, jobRpc, mkEntry, fb, fd, nf, dg, fileIcon, catIcon, sortFiles, markStale, dropFromIndex, errText, btn, empty, extOf } from './core.js';

export const hooks = {}; // filled by other modules (archive, tools) to avoid circular imports

// ---------------------------------------------------------------- locations
export async function addLocation() {
  try {
    const r = await rpc('pickTree', {});
    if (S.locs.some((l) => l.uri === r.uri)) { toast(t('loc_exists')); return null; }
    const loc = { uri: r.uri, name: r.name || t('folder') };
    S.locs.push(loc); save('locs');
    if (S.index) S.index.stale = true;
    toast(t('loc_added', { n: loc.name }));
    return loc;
  } catch (e) { if (e.message !== 'cancelled') toast(errText(e)); return null; }
}
export async function removeLocation(i) {
  const l = S.locs[i];
  if (!(await confirmBox(t('loc_remove'), t('loc_remove_msg', { n: l.name }), t('remove'), true))) return false;
  rpc('releaseTree', { uri: l.uri }).catch(() => {});
  S.locs.splice(i, 1); save('locs'); S.index = null; return true;
}

// ---------------------------------------------------------------- folder picker (copy/move/extract/zip destinations)
export function folderPicker(title) {
  return new Promise((resolve) => {
    let cur = null; const trail = []; let o;
    const body = h('div', { style: { overflowY: 'auto', flex: 1, minHeight: '220px' } });
    const crumb = h('div', { class: 'small muted ell ltr', style: { padding: '0 18px 6px' } });
    const choose = h('button', { class: 'btn primary', onclick: () => o.close({ uri: cur.uri, name: cur.name }) }, t('select_this_folder'));
    const mk = h('button', { class: 'btn ghost', onclick: async () => {
      const n = await promptBox(t('new_folder'), t('name'), '');
      if (!n) return;
      try { const r = await rpc('mkdir', { parent: cur.uri, name: n }); markStale(); trail.push(cur); cur = { uri: r.uri, name: n }; render(); } catch (e) { toast(errText(e)); }
    } }, t('new_folder'));
    async function render() {
      clear(body);
      crumb.textContent = cur ? trail.map((x) => x.name).concat(cur.name).join(' / ') : '';
      choose.disabled = !cur; mk.disabled = !cur;
      if (!cur) {
        if (!S.locs.length) { body.appendChild(empty('folder', t('no_locs_title'), t('no_locs_sub'), btn(t('add_folder'), async () => { if (await addLocation()) render(); }, 'primary', 'plus'))); return; }
        const rows = S.locs.map((l) => h('div', { class: 'row', onclick: () => { cur = { uri: l.uri, name: l.name }; trail.length = 0; render(); } }, h('div', { class: 'ico', style: { background: 'var(--c-dir)' } }, ic('folder')), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, l.name))));
        body.appendChild(h('div', { class: 'rows', style: { margin: '0 12px' } }, rows));
        body.appendChild(h('div', { style: { padding: '12px', textAlign: 'center' } }, btn(t('add_folder'), async () => { if (await addLocation()) render(); }, 'ghost', 'plus')));
        return;
      }
      body.appendChild(h('div', { class: 'spinner', style: { margin: '30px auto' } }));
      try {
        const list = (await rpc('list', { uri: cur.uri })).map((r) => mkEntry(r, 0)).filter((e) => e.d);
        clear(body);
        const up = h('div', { class: 'row', onclick: () => { cur = trail.length ? trail.pop() : null; render(); } }, h('div', { class: 'ico light' }, ic('up')), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, t('go_up'))));
        const rows = [up].concat(sortFiles(list, 'name', true).map((e) => h('div', { class: 'row', onclick: () => { trail.push(cur); cur = { uri: e.u, name: e.n }; render(); } }, h('div', { class: 'ico', style: { background: 'var(--c-dir)' } }, ic('folder')), h('div', { class: 'fill' }, h('div', { class: 'row-t' }, e.n)))));
        body.appendChild(h('div', { class: 'rows', style: { margin: '0 12px' } }, rows));
        if (!list.length) body.appendChild(h('div', { class: 'empty small' }, t('no_subfolders')));
      } catch (e) { clear(body); body.appendChild(empty('warn', t('error_title'), errText(e))); }
    }
    const box = h('div', { class: 'sheet', style: { height: '78%' } }, h('div', { class: 'mh' }, title || t('choose_folder')), crumb, body,
      h('div', { class: 'mf', style: { justifyContent: 'space-between' } }, mk, h('div', { class: 'flex hs8' }, h('button', { class: 'btn ghost', onclick: () => o.close(null) }, t('cancel')), choose)));
    const ov = h('div', { class: 'ov', onclick: (e) => { if (e.target === ov) o.close(null); } }, box);
    o = mount(ov, resolve); o.dismiss = null; render();
  });
}

// ---------------------------------------------------------------- favorites / recents
export const isFav = (e) => S.favs.some((f) => f.u === e.u);
export function toggleFav(e) {
  const i = S.favs.findIndex((f) => f.u === e.u);
  if (i >= 0) { S.favs.splice(i, 1); toast(t('fav_removed')); } else { S.favs.unshift({ u: e.u, n: e.n, d: e.d, m: e.m, s: e.s, t: e.t, p: e.p, path: e.path || e.n, x: e.x, c: e.c }); toast(t('fav_added')); }
  save('favs');
}
export function addRecent(e) {
  S.recents = S.recents.filter((r) => r.u !== e.u);
  S.recents.unshift({ u: e.u, n: e.n, d: false, m: e.m, s: e.s, t: e.t, p: e.p, path: e.path || e.n, x: e.x, c: e.c });
  S.recents.length = Math.min(S.recents.length, 30); save('recents');
}

// ---------------------------------------------------------------- file list component
const STEP = 200;
export function fileList(o) {
  // o: {items, view, sel:Set, onOpen(e), onSel(), showPath}
  const view = o.view || 'list';
  const wrap = h('div', { class: o.sel.size ? 'selmode' : '' });
  const root = h('div', { class: view === 'grid' ? 'fgrid' : 'rows' });
  const moreBtn = h('button', { class: 'btn ghost more hide' });
  wrap.appendChild(root); wrap.appendChild(moreBtn);
  const nodes = new Map(); let shown = 0, longed = false;

  function toggle(e) { if (o.sel.has(e.u)) o.sel.delete(e.u); else o.sel.add(e.u); sync(); if (o.onSel) o.onSel(); }
  function cell(e) {
    const chk = h('div', { class: 'chk' }, ic('check', 14));
    const sub = view === 'detailed' ? [fb(e.s), e.d ? t('folder') : (e.x || '—').toUpperCase(), fd(e.t, true)].join(' · ') : (e.d ? fd(e.t) : fb(e.s) + ' · ' + fd(e.t));
    const el = view === 'grid'
      ? h('div', { class: 'fcell' }, chk, fileIcon(e, 'big'), h('div', { class: 'nm', dir: 'auto' }, e.n))
      : h('div', { class: 'row' + (view === 'compact' ? ' compact' : '') }, chk, fileIcon(e, view === 'compact' ? 'sm' : ''), h('div', { class: 'fill' },
        h('div', { class: 'row-t ell', dir: 'auto' }, e.n),
        view === 'compact' ? null : h('div', { class: 'row-s ell' }, sub),
        (o.showPath || view === 'detailed') ? h('div', { class: 'row-s ell ltr' }, e.path) : null),
        view === 'compact' ? h('div', { class: 'row-s' }, e.d ? '' : fb(e.s)) : null);
    let tm = null, sx = 0, sy = 0;
    el.addEventListener('pointerdown', (ev) => { longed = false; sx = ev.clientX; sy = ev.clientY; tm = setTimeout(() => { longed = true; toggle(e); if (navigator.vibrate) try { navigator.vibrate(15); } catch (x) { /* no haptics */ } }, 450); });
    const stop = () => { clearTimeout(tm); };
    el.addEventListener('pointerup', stop); el.addEventListener('pointercancel', stop); el.addEventListener('pointerleave', stop);
    el.addEventListener('pointermove', (ev) => { if (Math.abs(ev.clientX - sx) > 8 || Math.abs(ev.clientY - sy) > 8) stop(); });
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
    el.addEventListener('click', () => { if (longed) { longed = false; return; } if (o.sel.size) toggle(e); else o.onOpen(e); });
    if (o.sel.has(e.u)) { el.classList.add('sel'); chk.classList.add('on'); }
    nodes.set(e.u, el);
    return el;
  }
  function more() {
    const sl = o.items.slice(shown, shown + STEP);
    sl.forEach((e) => root.appendChild(cell(e)));
    shown += sl.length;
    moreBtn.classList.toggle('hide', shown >= o.items.length);
    moreBtn.textContent = t('show_more', { n: nf(o.items.length - shown) });
  }
  function sync() {
    wrap.classList.toggle('selmode', o.sel.size > 0);
    nodes.forEach((n, u) => { const on = o.sel.has(u); n.classList.toggle('sel', on); const c = n.querySelector('.chk'); if (c) c.classList.toggle('on', on); });
  }
  moreBtn.addEventListener('click', more);
  more();
  return { el: wrap, sync };
}

// ---------------------------------------------------------------- operations
function failList(failed) {
  return h('div', { class: 'small' }, failed.slice(0, 12).map((f) => h('div', { class: 'row-s', style: { padding: '3px 0' } }, (f.name || f.uri || '') + ' — ' + f.error)));
}
export async function doTransfer(kind, items, ctx) {
  const dest = await folderPicker(t(kind === 'copy' ? 'copy_to' : 'move_to'));
  if (!dest) return;
  const ok = await confirmBox(t(kind + '_title'), t('confirm_transfer', { n: nf(items.length), dest: dest.name }), t(kind), false);
  if (!ok) return;
  try {
    const r = await enqueue(t('job_' + kind, { n: nf(items.length) }), kind, (upd, job) => jobRpc(job, upd, kind, { uris: items.map((i) => i.u), dest: dest.uri, verify: S.prefs.verify }));
    markStale();
    if (kind === 'move') dropFromIndex(items.map((i) => i.u));
    toast(t('transfer_done', { n: nf(r.ok) }));
    if (r.failed.length) modal({ title: t('some_failed', { n: nf(r.failed.length) }), body: failList(r.failed) });
    if (ctx && ctx.onChanged) ctx.onChanged();
  } catch (e) { toast(errText(e)); if (ctx && ctx.onChanged) ctx.onChanged(); }
}
export async function doDelete(items, ctx, force) {
  const total = items.reduce((a, i) => a + Math.max(0, i.s), 0);
  const needAsk = force !== false;
  if (needAsk) {
    const names = items.slice(0, 6).map((i) => h('div', { class: 'ell ltr small', dir: 'auto' }, '• ' + (i.path || i.n)));
    if (items.length > 6) names.push(h('div', { class: 'small muted' }, t('and_more', { n: nf(items.length - 6) })));
    const body = h('div', null, h('div', { class: 'small', style: { marginBottom: '8px' } }, t('delete_confirm', { n: nf(items.length), size: fb(total) })), names, h('div', { class: 'banner warn small', style: { marginTop: '10px' } }, ic('warn', 18), t('delete_permanent')));
    const ok = await modal({ title: t('delete'), body, dismissValue: false, actions: [{ label: t('cancel'), kind: 'ghost', value: false }, { label: t('delete'), kind: 'danger', value: true }] });
    if (!ok) return false;
  }
  try {
    const r = await enqueue(t('job_delete', { n: nf(items.length) }), 'delete', (upd, job) => jobRpc(job, upd, 'delete', { uris: items.map((i) => i.u) }));
    dropFromIndex(items.map((i) => i.u));
    toast(t('deleted_n', { n: nf(r.ok) }));
    if (r.failed.length) modal({ title: t('some_failed', { n: nf(r.failed.length) }), body: failList(r.failed) });
    if (ctx && ctx.onChanged) ctx.onChanged();
    return true;
  } catch (e) { toast(errText(e)); return false; }
}
export async function doRename(e, ctx) {
  const n = await promptBox(t('rename'), t('new_name'), e.n);
  if (!n || n === e.n) return;
  try { await rpc('rename', { uri: e.u, name: n }); markStale(); toast(t('renamed')); if (ctx && ctx.onChanged) ctx.onChanged(); } catch (x) { toast(errText(x)); }
}
export function openWith(e) { rpc('open', { uri: e.u, mime: e.m }).catch((x) => toast(errText(x))); }
export function shareItems(items) {
  const f = items.filter((i) => !i.d);
  if (!f.length) { toast(t('share_files_only')); return; }
  rpc('share', { uris: f.map((i) => i.u), mime: f[0].m || '*/*' }).catch((x) => toast(errText(x)));
}
export function propsSheet(e) {
  const rows = [[t('name'), e.n], [t('path'), e.path || e.n], [t('type'), e.d ? t('folder') : (e.x ? e.x.toUpperCase() : '—') + ' · ' + (e.m || '—')], [t('size'), e.d ? '—' : fb(e.s) + (e.s > 1023 ? ' (' + nf(e.s) + ' B)' : '')], [t('modified'), fd(e.t, true)]];
  const body = h('div', null, rows.map((r) => h('div', { class: 'kv' }, h('span', null, r[0]), h('span', { dir: 'auto' }, r[1]))));
  if (e.d) {
    const k = h('div', { class: 'kv' }, h('span', null, t('folder_size')), h('span', null, '…'));
    body.appendChild(k);
    rpc('list', { uri: e.u }).then((l) => { k.lastChild.textContent = t('n_items', { n: nf(l.length) }); }).catch(() => { k.lastChild.textContent = '—'; });
  }
  bigSheet(t('properties'), body);
}

// actions for a selection (used by the selection bar and the "more" sheet)
export function fileActions(items, ctx) {
  const one = items.length === 1 ? items[0] : null;
  const files = items.filter((i) => !i.d);
  const A = [
    { id: 'copy', icon: 'copy', label: t('copy'), run: () => doTransfer('copy', items, ctx) },
    { id: 'move', icon: 'move', label: t('move'), run: () => doTransfer('move', items, ctx) },
    { id: 'share', icon: 'share', label: t('share'), run: () => shareItems(items), skip: !files.length },
    { id: 'zip', icon: 'archive', label: t('compress'), run: () => hooks.compress && hooks.compress(items, ctx) },
    { id: 'rename', icon: 'edit', label: t('rename'), run: () => (one ? doRename(one, ctx) : hooks.batchRename && hooks.batchRename(items, ctx)) },
    { id: 'fav', icon: 'star', label: t('favorite'), run: () => { items.forEach((i) => { if (!isFav(i) || items.length === 1) toggleFav(i); }); if (ctx && ctx.onChanged) ctx.onChanged(true); }, skip: false },
    { id: 'hash', icon: 'hash', label: t('checksum'), run: () => hooks.hash && hooks.hash(one), skip: !one || one.d },
    { id: 'extract', icon: 'archive', label: t('extract'), run: () => hooks.extract && hooks.extract(one), skip: !one || one.x !== 'zip' },
    { id: 'props', icon: 'info', label: t('properties'), run: () => propsSheet(one), skip: !one },
    { id: 'delete', icon: 'trash', label: t('delete'), danger: true, run: () => doDelete(items, ctx) }
  ];
  return A.filter((a) => !a.skip);
}
export function selBar(sel, getItems, ctx) {
  const bar = h('div', { class: 'selbar hide' });
  function sync() {
    const n = sel.size; bar.classList.toggle('hide', n === 0); clear(bar);
    if (!n) return;
    const items = getItems();
    const acts = fileActions(items, ctx);
    const main = acts.filter((a) => ['copy', 'move', 'share', 'delete'].indexOf(a.id) >= 0);
    const rest = acts.filter((a) => main.indexOf(a) < 0);
    main.forEach((a) => bar.appendChild(h('button', { class: a.danger ? 'dangerc' : '', onclick: a.run }, ic(a.icon, 22), a.label)));
    bar.appendChild(h('button', { onclick: () => sheet(t('n_selected', { n: nf(n) }), rest.map((a) => ({ icon: a.icon, label: a.label, danger: a.danger, onClick: a.run }))) }, ic('more', 22), t('more')));
  }
  return { el: bar, sync };
}
