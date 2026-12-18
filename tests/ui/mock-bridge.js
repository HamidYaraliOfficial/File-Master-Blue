/* Test double for the Android bridge (window.FMB). It simulates an in-memory SAF file tree so the web UI
   can be exercised in Chromium. It is NOT the real Java code - the real bridge is only compile-checked here. */
(function () {
  var KB = 1024, MB = 1048576, DAY = 86400000, NOW = Date.now();
  var AUTH = 'content://com.android.externalstorage.documents/tree/primary%3A';
  var files = {}; // uri -> {u,n,m,s,t,p,d}
  var vault = { exists: false, unlocked: false, pw: '', items: [] };
  var log = (window.__bridgeLog = []);
  function uri(path) { return AUTH + 'X/document/primary%3A' + encodeURIComponent(path); }
  function mime(n) { var x = (n.split('.').pop() || '').toLowerCase(); return ({ jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', mp3: 'audio/mpeg', pdf: 'application/pdf', txt: 'text/plain', json: 'application/json', zip: 'application/zip', apk: 'application/vnd.android.package-archive', csv: 'text/csv', js: 'application/javascript', docx: 'application/vnd.openxmlformats' })[x] || 'application/octet-stream'; }
  function add(path, size, ageDays, isDir) {
    var parts = path.split('/'); var name = parts[parts.length - 1]; var parent = parts.slice(0, -1).join('/');
    files[path] = { path: path, u: uri(path), n: name, m: isDir ? 'vnd.android.document/directory' : mime(name), s: isDir ? -1 : size, t: NOW - ageDays * DAY, p: parent ? uri(parent) : uri(''), d: !!isDir };
  }
  window.__mockSeed = function () {
    files = {};
    ['Documents', 'Pictures', 'Pictures/Trip', 'Download', 'Download/Old', 'Music', 'Movies', 'Empty Folder', 'پوشه فارسی'].forEach(function (d) { add(d, 0, 5, true); });
    add('Documents/report.pdf', 3 * MB, 3); add('Documents/notes.txt', 2 * KB, 1); add('Documents/data.csv', 5 * KB, 9); add('Documents/config.json', 900, 40);
    add('Documents/script.js', 3 * KB, 20); add('Documents/گزارش سالانه.pdf', 2 * MB, 12); add('پوشه فارسی/فایل تست.txt', 120, 2); add('Documents/report copy.pdf', 3 * MB, 30);
    add('Pictures/Trip/IMG_001.jpg', 2 * MB, 4); add('Pictures/Trip/IMG_001 (1).jpg', 2 * MB, 4); add('Pictures/Trip/IMG_002.jpg', 3 * MB, 6); add('Pictures/Trip/IMG_002_small.jpg', 600 * KB, 6); add('Pictures/screenshot.png', 400 * KB, 2);
    add('Download/setup.apk', 38 * MB, 100); add('Download/archive.zip', 12 * MB, 8); add('Download/movie.mp4', 640 * MB, 400); add('Download/big.iso', 1500 * MB, 700); add('Download/Old/temp.tmp', 10 * KB, 300); add('Download/Old/backup.bak', 5 * MB, 500); add('Download/zero.bin', 0, 1);
    add('Music/song.mp3', 6 * MB, 60); add('Music/song (copy).mp3', 6 * MB, 60); add('Movies/clip.mp4', 80 * MB, 20);
    window.__texts = { 'Documents/notes.txt': 'Hello File Master Blue\nسلام دنیا\nline three\n', 'Documents/config.json': '{"name":"fmb","items":[1,2,3],"ok":true}', 'Documents/script.js': 'function hi(){\n  // greet\n  return "hello" + 42;\n}\n', 'Documents/data.csv': 'name,qty\nپیچ,10\nmehr,"2,5"\n', 'پوشه فارسی/فایل تست.txt': 'متن آزمایشی' };
  };
  window.__mockSeed();
  function byPath(p) { return files[p]; }
  function sz(f) { return f.d ? -1 : Math.round(f.s * (window.__mockScale || 1)); }
  function row(f, parentUri) { return [f.u, f.n, f.m, sz(f), f.t, parentUri, f.d ? 1 : 0, f.path]; }
  function childrenOf(dirUri) { var dp = null; Object.keys(files).forEach(function (k) { if (files[k].u === dirUri) dp = k; }); if (dirUri === uri('')) dp = ''; return Object.keys(files).filter(function (k) { var par = k.split('/').slice(0, -1).join('/'); return par === dp; }).map(function (k) { return files[k]; }); }
  function pathOf(u) { var r = null; Object.keys(files).forEach(function (k) { if (files[k].u === u) r = k; }); return r; }
  var hashes = {};
  function hashOf(f) { var key = f.s + ':' + f.n.replace(/ \(\d+\)|\(copy\)| copy|_small/g, '').replace(/\s+/g, ''); return hashes[key] || (hashes[key] = ('' + (key.length * 2654435761 >>> 0).toString(16) + 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789').slice(0, 64)); }
  var handlers = {
    deviceInfo: function () { return { sdk: 34, release: '14', model: 'Mock Phone', webview: 'MockWebView/120', app: '1.0.0', volumes: [{ kind: 'internal', total: 128 * 1073741824, free: 51 * 1073741824 }, { kind: 'external', total: 64 * 1073741824, free: 40 * 1073741824 }] }; },
    pickTree: function () { return { uri: uri(''), name: 'Phone storage' }; },
    pickFiles: function (a) { var f = byPath('Documents/report.pdf'); var z = byPath('Download/archive.zip'); var r = a.mimes && a.mimes[0] && a.mimes[0].indexOf('zip') >= 0 ? [z] : [f, byPath('Documents/report copy.pdf')]; if (a.multiple === false) r = r.slice(0, 1); return r.map(function (x) { return { uri: x.u, name: x.n, size: x.s, mime: x.m, mtime: x.t }; }); },
    releaseTree: function () { return true; },
    list: function (a) { return childrenOf(a.uri).map(function (f) { return row(f, a.uri); }); },
    scan: function (a, id) { var all = Object.keys(files).map(function (k) { return row(files[k], files[k].p); }); progress(id, { entries: all, count: all.length }); return { count: all.length, truncated: false }; },
    mkdir: function (a) { var dp = pathOf(a.parent) || ''; add((dp ? dp + '/' : '') + a.name, 0, 0, true); return { uri: files[(dp ? dp + '/' : '') + a.name].u }; },
    rename: function (a) { var p = pathOf(a.uri); var f = files[p]; delete files[p]; var np = p.split('/').slice(0, -1).concat(a.name).join('/'); f.path = np; f.n = a.name; f.u = uri(np); files[np] = f; return { uri: f.u }; },
    delete: function (a) { a.uris.forEach(function (u) { var p = pathOf(u); if (p !== null) Object.keys(files).forEach(function (k) { if (k === p || k.indexOf(p + '/') === 0) delete files[k]; }); }); return { ok: a.uris.length, failed: [] }; },
    copy: function (a, id) { var dp = pathOf(a.dest) || ''; a.uris.forEach(function (u) { var f = files[pathOf(u)]; add((dp ? dp + '/' : '') + f.n + (dp === f.p.split('/').slice(0, -1).join('/') ? '' : ''), f.s, 0, f.d); }); progress(id, { done: 5, total: 10, items: a.uris.length, itemsDone: 1, file: 'x' }); return { ok: a.uris.length, failed: [], bytes: 0 }; },
    move: function (a) { var dp = pathOf(a.dest) || ''; a.uris.forEach(function (u) { var p = pathOf(u); var f = files[p]; delete files[p]; var np = (dp ? dp + '/' : '') + f.n; f.path = np; f.u = uri(np); f.p = a.dest; files[np] = f; }); return { ok: a.uris.length, failed: [], bytes: 0 }; },
    hash: function (a) { var f = files[pathOf(a.uri)] || { s: 1, n: 'x' }; var h = hashOf(f); var r = {}; (a.algos || ['SHA-256']).forEach(function (al) { r[al] = al === 'MD5' ? h.slice(0, 32) : al === 'SHA-1' ? h.slice(0, 40) : h; }); return { hashes: r, size: f.s }; },
    dupes: function (a, id) { var g = {}; a.items.forEach(function (it) { var f = files[pathOf(it.u)]; if (!f) return; var k = hashOf(f); (g[k] = g[k] || []).push(it.u); }); progress(id, { items: a.items.length, itemsDone: a.items.length, phase: 'verify', file: 'x' }); return { groups: Object.keys(g).filter(function (k) { return g[k].length > 1; }).map(function (k) { return { size: sz(files[pathOf(g[k][0])]), hash: k, uris: g[k] }; }) }; },
    similar: function (a) { var g = {}; a.items.forEach(function (it) { var f = files[pathOf(it.u)]; var k = f.n.replace(/ \(\d+\)|_small/g, ''); (g[k] = g[k] || []).push({ u: it.u, w: 4000, h: 3000, d: g[k] ? 3 : 0 }); }); return { groups: Object.keys(g).filter(function (k) { return g[k].length > 1; }).map(function (k) { return { files: g[k] }; }), truncated: false }; },
    zipList: function () { return { entries: [{ name: 'readme.txt', size: 100, csize: 80, dir: false, unsafe: false, exec: false }, { name: 'img/a.png', size: 5000, csize: 4000, dir: false, unsafe: false, exec: false }, { name: '../evil.sh', size: 10, csize: 10, dir: false, unsafe: true, exec: true }, { name: 'tool.apk', size: 9000, csize: 8000, dir: false, unsafe: false, exec: true }], total: 14110, count: 4, unsafe: 1, executables: 2, bomb: false, error: '', archiveSize: 12 * MB }; },
    zip: function (a, id) { progress(id, { done: 3, total: 10, items: 0, itemsDone: 0, file: 'a' }); return { uri: 'content://x/out.zip', name: a.name + '.zip', size: 800 * KB, original: 2 * MB, files: a.uris.length }; },
    unzip: function () { return { extracted: 2, blocked: 1, skipped: 0, executables: 1, bytes: 5100, folder: 'archive' }; },
    text: function (a) { var p = pathOf(a.uri); var tx = window.__texts[p]; if (tx == null) return { binary: true, size: 10 }; return { text: tx, enc: 'UTF-8', truncated: false }; },
    apkInfo: function () { return { package: 'com.example.app', label: 'Example', version: '2.1', versionCode: 21, cert: 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12', permissions: 3 }; },
    pdfInfo: function () { return { pages: 3 }; },
    share: function () { return true; }, open: function () { return true; }, shareText: function () { return true; }, secure: function (a) { window.__secure = a.on; return true; },
    vaultStatus: function () { return { exists: vault.exists, unlocked: vault.unlocked }; },
    vaultCreate: function (a) { vault.exists = true; vault.pw = a.pw; return true; },
    vaultUnlock: function (a) { if (a.pw !== vault.pw) throw new Error('wrong password'); vault.unlocked = true; return true; },
    vaultLock: function () { vault.unlocked = false; return true; }, vaultAuto: function () { return true; },
    vaultList: function () { return vault.items.slice(); },
    vaultImport: function (a) { a.uris.forEach(function (u, i) { vault.items.push({ id: 'v' + i + vault.items.length, name: files[pathOf(u)].n, mime: files[pathOf(u)].m, size: files[pathOf(u)].s, added: NOW }); }); return { ok: a.uris.length, failed: [] }; },
    vaultExport: function () { return { name: 'x' }; },
    vaultDelete: function (a) { vault.items = vault.items.filter(function (i) { return a.ids.indexOf(i.id) < 0; }); return true; }
  };
  function progress(id, o) { window.__fmbProgress(id, JSON.stringify(o)); } // same ordering as the Java bridge: progress first, reply after
  var cancelled = {};
  window.FMB = {
    call: function (id, op, argsJson) {
      var a = JSON.parse(argsJson || '{}'); log.push([op, a]);
      if (op === 'cancel') { cancelled[a.target] = true; setTimeout(function () { window.__fmbReply(id, true, 'true'); }, 0); return; }
      setTimeout(function () {
        try {
          if (window.__mockFail && window.__mockFail === op) throw new Error('mock failure');
          var h = handlers[op]; if (!h) throw new Error('unknown op ' + op);
          var r = h(a, id);
          window.__fmbReply(id, true, JSON.stringify(r === undefined ? null : r));
        } catch (e) { window.__fmbReply(id, false, JSON.stringify(e.message)); }
      }, window.__mockDelay || 5);
    }
  };
})();
