package com.hamidyarali.filemasterblue;

import android.app.Activity;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CoderResult;
import java.nio.charset.CodingErrorAction;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The only door between the web UI and the device. JavaScript calls {@link #call}; the work runs on a
 * background pool and the answer is posted back through window.__fmbReply / window.__fmbProgress.
 * No permission is declared: every file is reached through folders the user picked (SAF).
 */
public final class Bridge {
    static final int RC_TREE = 101, RC_PICK = 102;
    private static final Object NOREPLY = new Object();
    private static final int SCAN_LIMIT = 500000;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final MainActivity act;
    private final WebView web;
    final Saf saf;
    final VaultStore vault;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<String, Job>();
    private volatile String pendingTree, pendingPick;
    private volatile boolean vaultAuto = true;

    static final class Job implements CancelFlag {
        final String id;
        volatile boolean cancelled;
        Job(String id) { this.id = id; }
        public boolean is() { return cancelled; }
    }

    Bridge(MainActivity a, WebView w) {
        act = a;
        web = w;
        saf = new Saf(a);
        vault = new VaultStore(a);
    }

    // ---------------------------------------------------------------- plumbing

    @JavascriptInterface
    public void call(final String id, final String op, final String argsJson) {
        final Job job = new Job(id);
        if ("cancel".equals(op)) {
            try {
                Job j = jobs.get(new JSONObject(argsJson).optString("target"));
                if (j != null) j.cancelled = true;
            } catch (Exception ignored) { }
            reply(id, true, Boolean.TRUE);
            return;
        }
        jobs.put(id, job);
        pool.execute(new Runnable() {
            public void run() {
                try {
                    Object r = dispatch(op, new JSONObject(argsJson), job);
                    if (r != NOREPLY) reply(id, true, r);
                } catch (Cancelled c) {
                    reply(id, false, "cancelled");
                } catch (Throwable e) {
                    reply(id, false, msg(e));
                } finally {
                    jobs.remove(id);
                }
            }
        });
    }

    private static String msg(Throwable e) {
        String m = e.getMessage();
        return (m == null || m.length() == 0) ? e.getClass().getSimpleName() : m;
    }

    private void eval(final String js) {
        act.runOnUiThread(new Runnable() { public void run() { web.evaluateJavascript(js, null); } });
    }

    private static String payload(Object o) {
        if (o == null) return "null";
        if (o instanceof String) return JSONObject.quote((String) o);
        return String.valueOf(o);
    }

    void reply(String id, boolean ok, Object o) {
        eval("window.__fmbReply(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(payload(o)) + ")");
    }

    void progress(String id, JSONObject o) {
        eval("window.__fmbProgress(" + JSONObject.quote(id) + "," + JSONObject.quote(o.toString()) + ")");
    }

    private static JSONObject jo(Object... kv) throws Exception {
        JSONObject o = new JSONObject();
        for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]);
        return o;
    }

    /** Throttled progress emitter (also a byte counter). */
    private final class Prog implements Tick {
        final String id;
        long done, total;
        int items, itemsDone;
        String file = "", phase = "";
        long last;

        Prog(String id) { this.id = id; }

        public void add(long n) {
            done += n;
            long now = System.currentTimeMillis();
            if (now - last > 150) push();
        }

        void push() {
            last = System.currentTimeMillis();
            try {
                progress(id, jo("done", done, "total", total, "items", items, "itemsDone", itemsDone, "file", file, "phase", phase));
            } catch (Exception ignored) { }
        }
    }

    private static JSONArray row(Saf.Ent e, Uri parent, String path) {
        JSONArray r = new JSONArray();
        r.put(e.uri.toString()).put(e.name).put(e.mime == null ? "" : e.mime).put(e.size).put(e.mtime)
            .put(parent.toString()).put(e.dir ? 1 : 0).put(path == null ? "" : path);
        return r;
    }

    // ---------------------------------------------------------------- activity results

    void onResult(int rc, int res, Intent data) {
        try {
            if (rc == RC_TREE) {
                String id = pendingTree;
                pendingTree = null;
                if (id == null) return;
                if (res != Activity.RESULT_OK || data == null || data.getData() == null) { reply(id, false, "cancelled"); return; }
                Uri tree = data.getData();
                try {
                    act.getContentResolver().takePersistableUriPermission(tree,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                } catch (Exception ignored) { }
                Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                String name = "";
                try { name = saf.stat(root).name; } catch (Exception ignored) { }
                reply(id, true, jo("uri", root.toString(), "name", name));
            } else if (rc == RC_PICK) {
                String id = pendingPick;
                pendingPick = null;
                if (id == null) return;
                if (res != Activity.RESULT_OK || data == null) { reply(id, false, "cancelled"); return; }
                List<Uri> us = new ArrayList<Uri>();
                if (data.getClipData() != null) {
                    ClipData cd = data.getClipData();
                    for (int i = 0; i < cd.getItemCount(); i++) us.add(cd.getItemAt(i).getUri());
                } else if (data.getData() != null) us.add(data.getData());
                JSONArray out = new JSONArray();
                for (Uri u : us) {
                    try {
                        Saf.Ent e = saf.stat(u);
                        out.put(jo("uri", u.toString(), "name", e.name, "size", e.size, "mime", e.mime == null ? "" : e.mime, "mtime", e.mtime));
                    } catch (Exception ex) {
                        out.put(jo("uri", u.toString(), "name", String.valueOf(u.getLastPathSegment()), "size", -1, "mime", "", "mtime", 0));
                    }
                }
                reply(id, true, out);
            }
        } catch (Exception e) {
            // nothing sensible to do; the JS promise times out on its own
        }
    }

    void onStop() {
        if (vaultAuto) vault.lock();
    }

    // ---------------------------------------------------------------- dispatcher

    private Object dispatch(String op, JSONObject a, Job job) throws Exception {
        if (op.equals("deviceInfo")) return deviceInfo();
        if (op.equals("pickTree")) {
            pendingTree = job.id;
            act.runOnUiThread(new Runnable() {
                public void run() {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                    try { act.startActivityForResult(i, RC_TREE); } catch (ActivityNotFoundException e) { reply(pendingTree, false, "no file picker"); }
                }
            });
            return NOREPLY;
        }
        if (op.equals("pickFiles")) {
            pendingPick = job.id;
            final boolean multi = a.optBoolean("multiple", true);
            final JSONArray mimes = a.optJSONArray("mimes");
            act.runOnUiThread(new Runnable() {
                public void run() {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multi);
                    if (mimes != null && mimes.length() > 0) {
                        String[] m = new String[mimes.length()];
                        for (int k = 0; k < m.length; k++) m[k] = mimes.optString(k);
                        i.putExtra(Intent.EXTRA_MIME_TYPES, m);
                    }
                    try { act.startActivityForResult(i, RC_PICK); } catch (ActivityNotFoundException e) { reply(pendingPick, false, "no file picker"); }
                }
            });
            return NOREPLY;
        }
        if (op.equals("releaseTree")) {
            try {
                act.getContentResolver().releasePersistableUriPermission(Saf.tree(Saf.parse(a.getString("uri"))),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception ignored) { }
            return Boolean.TRUE;
        }
        if (op.equals("list")) {
            Uri d = Saf.parse(a.getString("uri"));
            JSONArray r = new JSONArray();
            for (Saf.Ent e : saf.list(d)) r.put(row(e, d, null));
            return r;
        }
        if (op.equals("stat")) {
            Uri u = Saf.parse(a.getString("uri"));
            return row(saf.stat(u), u, null);
        }
        if (op.equals("scan")) return scan(a, job);
        if (op.equals("mkdir")) return jo("uri", saf.mkdir(Saf.parse(a.getString("parent")), a.getString("name")).toString());
        if (op.equals("rename")) return jo("uri", saf.rename(Saf.parse(a.getString("uri")), a.getString("name")).toString());
        if (op.equals("delete")) return delete(a, job);
        if (op.equals("copy") || op.equals("move")) return copyMove(op.equals("move"), a, job);
        if (op.equals("hash")) return hash(a, job);
        if (op.equals("dupes")) return dupes(a, job);
        if (op.equals("similar")) return similar(a, job);
        if (op.equals("zipList")) return zipList(a, job);
        if (op.equals("zip")) return zip(a, job);
        if (op.equals("unzip")) return unzip(a, job);
        if (op.equals("text")) return text(a);
        if (op.equals("apkInfo")) return apkInfo(a);
        if (op.equals("pdfInfo")) return pdfInfo(a);
        if (op.equals("share")) { share(a); return Boolean.TRUE; }
        if (op.equals("open")) { open(a); return Boolean.TRUE; }
        if (op.equals("shareText")) { shareText(a.getString("text")); return Boolean.TRUE; }
        if (op.equals("secure")) { act.setSecure(a.optBoolean("on")); return Boolean.TRUE; }
        if (op.startsWith("vault")) return vaultOp(op, a, job);
        throw new IllegalArgumentException("unknown op " + op);
    }

    // ---------------------------------------------------------------- device

    private Object deviceInfo() throws Exception {
        JSONArray vols = new JSONArray();
        File[] dirs = act.getExternalFilesDirs(null);
        if (dirs != null) {
            for (int i = 0; i < dirs.length; i++) {
                if (dirs[i] == null) continue;
                try {
                    StatFs sf = new StatFs(dirs[i].getPath());
                    vols.put(jo("kind", i == 0 ? "internal" : "external", "total", sf.getTotalBytes(), "free", sf.getAvailableBytes()));
                } catch (Exception ignored) { }
            }
        }
        String web = "";
        String app = "";
        try {
            if (Build.VERSION.SDK_INT >= 26 && WebView.getCurrentWebViewPackage() != null) web = WebView.getCurrentWebViewPackage().versionName;
            app = act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
        } catch (Exception ignored) { }
        return jo("sdk", Build.VERSION.SDK_INT, "release", Build.VERSION.RELEASE, "model", Build.MODEL,
            "volumes", vols, "webview", web, "app", app);
    }

    // ---------------------------------------------------------------- scanning

    private Object scan(JSONObject a, Job job) throws Exception {
        Uri root = Saf.parse(a.getString("uri"));
        ArrayDeque<Object[]> st = new ArrayDeque<Object[]>();
        st.push(new Object[]{root, a.optString("name", "")});
        JSONArray batch = new JSONArray();
        int count = 0;
        boolean trunc = false;
        outer:
        while (!st.isEmpty()) {
            if (job.cancelled) throw new Cancelled();
            Object[] n = st.pop();
            Uri d = (Uri) n[0];
            String p = (String) n[1];
            List<Saf.Ent> kids;
            try { kids = saf.list(d); } catch (Exception e) { continue; }
            for (Saf.Ent e : kids) {
                String ep = p.length() == 0 ? e.name : p + "/" + e.name;
                batch.put(row(e, d, ep));
                count++;
                if (e.dir) st.push(new Object[]{e.uri, ep});
                if (batch.length() >= 400) {
                    progress(job.id, jo("entries", batch, "count", count));
                    batch = new JSONArray();
                }
                if (count >= SCAN_LIMIT) { trunc = true; break outer; }
            }
        }
        if (batch.length() > 0) progress(job.id, jo("entries", batch, "count", count));
        return jo("count", count, "truncated", trunc);
    }

    // ---------------------------------------------------------------- delete / copy / move

    private Object delete(JSONObject a, Job job) throws Exception {
        JSONArray us = a.getJSONArray("uris");
        JSONArray failed = new JSONArray();
        int ok = 0;
        Prog p = new Prog(job.id);
        p.items = us.length();
        for (int i = 0; i < us.length(); i++) {
            if (job.cancelled) throw new Cancelled();
            p.itemsDone = i;
            p.push();
            String s = us.getString(i);
            try {
                if (saf.delete(Saf.parse(s))) ok++; else failed.put(jo("uri", s, "error", "delete refused"));
            } catch (Exception e) {
                failed.put(jo("uri", s, "error", msg(e)));
            }
        }
        return jo("ok", ok, "failed", failed);
    }

    private String hashOf(Uri u, CancelFlag c, Tick t) throws Exception {
        InputStream in = saf.cr.openInputStream(u);
        try { return Hashing.digest(in, "SHA-256", c, t); } finally { Hashing.closeQuiet(in); }
    }

    private void verifyCopy(Saf.Ent src, Uri dst, boolean byHash, CancelFlag c) throws Exception {
        Saf.Ent d = saf.stat(dst);
        if (src.dir) {
            if (saf.sizeOf(src, c) != saf.sizeOf(d, c)) throw new IOException("size mismatch after copy");
            return;
        }
        if (src.size >= 0 && d.size != src.size) throw new IOException("size mismatch after copy");
        if (byHash && !hashOf(src.uri, c, null).equals(hashOf(dst, c, null))) throw new IOException("hash mismatch after copy");
    }

    private Object copyMove(boolean move, JSONObject a, Job job) throws Exception {
        JSONArray us = a.getJSONArray("uris");
        Uri dest = Saf.parse(a.getString("dest"));
        boolean verify = a.optBoolean("verify", false);
        List<Saf.Ent> src = new ArrayList<Saf.Ent>();
        long total = 0;
        for (int i = 0; i < us.length(); i++) {
            Saf.Ent e = saf.stat(Saf.parse(us.getString(i)));
            src.add(e);
            total += saf.sizeOf(e, job);
        }
        Prog p = new Prog(job.id);
        p.total = total;
        p.items = src.size();
        Set<String> taken = saf.names(dest);
        JSONArray failed = new JSONArray();
        int ok = 0;
        for (int i = 0; i < src.size(); i++) {
            Saf.Ent e = src.get(i);
            p.file = e.name;
            p.itemsDone = i;
            p.push();
            Uri nu = null;
            try {
                nu = e.dir ? saf.copyTree(e, dest, taken, job, p) : saf.copyFile(e, dest, taken, job, p);
                if (move || verify) verifyCopy(e, nu, verify, job);
                if (move && !saf.delete(e.uri)) throw new IOException("copied, but the original could not be removed");
                ok++;
            } catch (Cancelled c) {
                throw c;
            } catch (Exception ex) {
                if (nu != null && verify && ex.getMessage() != null && ex.getMessage().contains("mismatch")) saf.delete(nu);
                failed.put(jo("name", e.name, "error", msg(ex)));
            }
        }
        return jo("ok", ok, "failed", failed, "bytes", p.done);
    }

    // ---------------------------------------------------------------- hashing / duplicates / similar images

    private Object hash(JSONObject a, Job job) throws Exception {
        Uri u = Saf.parse(a.getString("uri"));
        JSONArray al = a.optJSONArray("algos");
        if (al == null) al = new JSONArray().put("SHA-256");
        Saf.Ent e = saf.stat(u);
        MessageDigest[] mds = new MessageDigest[al.length()];
        for (int i = 0; i < mds.length; i++) mds[i] = MessageDigest.getInstance(al.getString(i));
        Prog p = new Prog(job.id);
        p.total = Math.max(0, e.size);
        InputStream in = saf.cr.openInputStream(u);
        try {
            byte[] b = new byte[65536];
            int n;
            while ((n = in.read(b)) > 0) {
                if (job.cancelled) throw new Cancelled();
                for (MessageDigest m : mds) m.update(b, 0, n);
                p.add(n);
            }
        } finally { Hashing.closeQuiet(in); }
        JSONObject r = new JSONObject();
        for (int i = 0; i < mds.length; i++) r.put(al.getString(i), Hashing.hex(mds[i].digest()));
        return jo("hashes", r, "size", e.size);
    }

    private Object dupes(JSONObject a, Job job) throws Exception {
        JSONArray items = a.getJSONArray("items");
        final int PART = 65536;
        Map<Long, List<String>> bySize = new LinkedHashMap<Long, List<String>>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject o = items.getJSONObject(i);
            long s = o.getLong("s");
            if (s <= 0) continue;
            List<String> l = bySize.get(s);
            if (l == null) { l = new ArrayList<String>(); bySize.put(s, l); }
            l.add(o.getString("u"));
        }
        int todo = 0;
        for (List<String> l : bySize.values()) if (l.size() > 1) todo += l.size();
        Prog p = new Prog(job.id);
        p.items = todo;
        p.phase = "scan";
        Map<String, List<String>> pre = new LinkedHashMap<String, List<String>>();
        Map<String, Long> sizes = new HashMap<String, Long>();
        for (Map.Entry<Long, List<String>> en : bySize.entrySet()) {
            if (en.getValue().size() < 2) continue;
            long size = en.getKey();
            for (String us : en.getValue()) {
                if (job.cancelled) throw new Cancelled();
                p.file = us;
                p.itemsDone++;
                p.push();
                try {
                    InputStream in = saf.cr.openInputStream(Saf.parse(us));
                    String key;
                    try {
                        key = size <= PART ? "F:" + size + ":" + Hashing.digest(in, "SHA-256", job, p) : "P:" + size + ":" + Hashing.head(in, PART);
                    } finally { Hashing.closeQuiet(in); }
                    List<String> l = pre.get(key);
                    if (l == null) { l = new ArrayList<String>(); pre.put(key, l); }
                    l.add(us);
                    sizes.put(key, size);
                } catch (Cancelled c) { throw c; } catch (Exception ignored) { }
            }
        }
        JSONArray groups = new JSONArray();
        Map<String, List<String>> full = new LinkedHashMap<String, List<String>>();
        int more = 0;
        for (Map.Entry<String, List<String>> en : pre.entrySet()) if (en.getKey().startsWith("P:") && en.getValue().size() > 1) more += en.getValue().size();
        p.items += more;
        p.phase = "verify";
        for (Map.Entry<String, List<String>> en : pre.entrySet()) {
            List<String> l = en.getValue();
            if (l.size() < 2) continue;
            if (en.getKey().startsWith("F:")) {
                groups.put(jo("size", sizes.get(en.getKey()), "hash", en.getKey().substring(en.getKey().lastIndexOf(':') + 1), "uris", new JSONArray(l)));
                continue;
            }
            Map<String, List<String>> sub = new LinkedHashMap<String, List<String>>();
            for (String us : l) {
                if (job.cancelled) throw new Cancelled();
                p.file = us;
                p.itemsDone++;
                p.push();
                try {
                    String h = hashOf(Saf.parse(us), job, p);
                    List<String> sl = sub.get(h);
                    if (sl == null) { sl = new ArrayList<String>(); sub.put(h, sl); }
                    sl.add(us);
                } catch (Cancelled c) { throw c; } catch (Exception ignored) { }
            }
            for (Map.Entry<String, List<String>> se : sub.entrySet())
                if (se.getValue().size() > 1) groups.put(jo("size", sizes.get(en.getKey()), "hash", se.getKey(), "uris", new JSONArray(se.getValue())));
        }
        return jo("groups", groups);
    }

    private long dhashOf(Uri u, int[] wh) throws Exception {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        InputStream in = saf.cr.openInputStream(u);
        try { BitmapFactory.decodeStream(in, null, o); } finally { Hashing.closeQuiet(in); }
        if (o.outWidth <= 0 || o.outHeight <= 0) throw new IOException("not an image");
        wh[0] = o.outWidth;
        wh[1] = o.outHeight;
        int s = 1;
        while (o.outWidth / (s * 2) >= 64 && o.outHeight / (s * 2) >= 64) s *= 2;
        o.inJustDecodeBounds = false;
        o.inSampleSize = s;
        in = saf.cr.openInputStream(u);
        Bitmap b;
        try { b = BitmapFactory.decodeStream(in, null, o); } finally { Hashing.closeQuiet(in); }
        if (b == null) throw new IOException("decode failed");
        Bitmap sm = Bitmap.createScaledBitmap(b, 9, 8, true);
        int[] px = new int[72];
        sm.getPixels(px, 0, 9, 0, 0, 9, 8);
        int[] g = new int[72];
        for (int i = 0; i < 72; i++) g[i] = DHash.gray(px[i]);
        if (sm != b) sm.recycle();
        b.recycle();
        return DHash.hash(g);
    }

    private Object similar(JSONObject a, Job job) throws Exception {
        JSONArray items = a.getJSONArray("items");
        int maxDist = a.optInt("maxDist", 8);
        int n = Math.min(items.length(), 6000);
        long[] h = new long[n];
        boolean[] ok = new boolean[n];
        int[] w = new int[n], hh = new int[n];
        Prog p = new Prog(job.id);
        p.items = n;
        p.phase = "hash";
        for (int i = 0; i < n; i++) {
            if (job.cancelled) throw new Cancelled();
            p.itemsDone = i;
            p.push();
            try {
                int[] wh = new int[2];
                h[i] = dhashOf(Saf.parse(items.getJSONObject(i).getString("u")), wh);
                w[i] = wh[0];
                hh[i] = wh[1];
                ok[i] = true;
            } catch (Cancelled c) { throw c; } catch (Throwable ignored) { }
        }
        int[] par = new int[n];
        for (int i = 0; i < n; i++) par[i] = i;
        p.phase = "group";
        p.push();
        for (int i = 0; i < n; i++) {
            if (!ok[i]) continue;
            if ((i & 63) == 0 && job.cancelled) throw new Cancelled();
            for (int j = i + 1; j < n; j++) {
                if (ok[j] && DHash.dist(h[i], h[j]) <= maxDist) {
                    int ra = find(par, i), rb = find(par, j);
                    if (ra != rb) par[Math.max(ra, rb)] = Math.min(ra, rb);
                }
            }
        }
        Map<Integer, List<Integer>> g = new LinkedHashMap<Integer, List<Integer>>();
        for (int i = 0; i < n; i++) {
            if (!ok[i]) continue;
            int r = find(par, i);
            List<Integer> l = g.get(r);
            if (l == null) { l = new ArrayList<Integer>(); g.put(r, l); }
            l.add(i);
        }
        JSONArray groups = new JSONArray();
        for (List<Integer> l : g.values()) {
            if (l.size() < 2) continue;
            JSONArray files = new JSONArray();
            for (int idx : l) files.put(jo("u", items.getJSONObject(idx).getString("u"), "w", w[idx], "h", hh[idx], "d", DHash.dist(h[l.get(0)], h[idx])));
            groups.put(jo("files", files));
        }
        return jo("groups", groups, "truncated", items.length() > n);
    }

    private static int find(int[] p, int x) {
        while (p[x] != x) { p[x] = p[p[x]]; x = p[x]; }
        return x;
    }

    // ---------------------------------------------------------------- archives

    private static final class CountIn extends FilterInputStream {
        long count;
        CountIn(InputStream in) { super(in); }
        @Override public int read() throws IOException { int b = super.read(); if (b >= 0) count++; return b; }
        @Override public int read(byte[] b, int o, int l) throws IOException { int n = super.read(b, o, l); if (n > 0) count += n; return n; }
    }

    private Object zipList(JSONObject a, Job job) throws Exception {
        Uri u = Saf.parse(a.getString("uri"));
        Saf.Ent ze = saf.stat(u);
        CountIn cin = new CountIn(saf.cr.openInputStream(u));
        ZipInputStream zin = new ZipInputStream(cin);
        JSONArray list = new JSONArray();
        long total = 0;
        int unsafe = 0, execs = 0, count = 0;
        boolean bomb = false;
        String err = "";
        byte[] buf = new byte[65536];
        Prog p = new Prog(job.id);
        p.total = Math.max(0, ze.size);
        try {
            ZipEntry en;
            while ((en = zin.getNextEntry()) != null) {
                if (job.cancelled) throw new Cancelled();
                if (++count > ZipGuard.MAX_ENTRIES) { bomb = true; break; }
                long before = cin.count, w = 0;
                int n;
                while ((n = zin.read(buf)) > 0) {
                    w += n;
                    total += n;
                    if (job.cancelled) throw new Cancelled();
                    if (total > ZipGuard.MAX_TOTAL || ZipGuard.suspiciousRatio(w, cin.count - before)) { bomb = true; break; }
                }
                p.done = cin.count;
                p.push();
                if (bomb) break;
                String rel = ZipGuard.sanitize(en.getName());
                boolean bad = rel == null;
                boolean ex = !en.isDirectory() && ZipGuard.isExecutable(en.getName());
                if (bad) unsafe++;
                if (ex) execs++;
                list.put(jo("name", en.getName(), "size", w, "csize", Math.max(0, en.getCompressedSize()), "dir", en.isDirectory(), "unsafe", bad, "exec", ex, "time", en.getTime()));
            }
        } catch (java.util.zip.ZipException e) {
            err = msg(e);
        } finally { Hashing.closeQuiet(zin); }
        return jo("entries", list, "total", total, "count", list.length(), "unsafe", unsafe, "executables", execs, "bomb", bomb, "error", err, "archiveSize", ze.size);
    }

    private long addZip(ZipOutputStream zo, Saf.Ent e, String prefix, Set<String> used, Uri self, CancelFlag c, Tick t) throws IOException {
        if (self != null && e.uri.equals(self)) return 0;
        String nm = prefix + e.name + (e.dir ? "/" : "");
        String key = nm;
        for (int i = 1; used.contains(key.toLowerCase()); i++) key = prefix + e.name + " (" + i + ")" + (e.dir ? "/" : "");
        used.add(key.toLowerCase());
        ZipEntry ze = new ZipEntry(key);
        if (e.mtime > 0) ze.setTime(e.mtime);
        zo.putNextEntry(ze);
        long files = 0;
        if (e.dir) {
            zo.closeEntry();
            for (Saf.Ent k : saf.list(e.uri)) files += addZip(zo, k, key, used, self, c, t);
        } else {
            InputStream in = saf.cr.openInputStream(e.uri);
            try { saf.copyStream(in, zo, c, t); } finally { Hashing.closeQuiet(in); }
            zo.closeEntry();
            files = 1;
        }
        return files;
    }

    private Object zip(JSONObject a, Job job) throws Exception {
        JSONArray us = a.getJSONArray("uris");
        Uri dest = Saf.parse(a.getString("dest"));
        int level = Math.max(0, Math.min(9, a.optInt("level", 6)));
        String name = a.optString("name", "archive");
        if (!name.toLowerCase().endsWith(".zip")) name += ".zip";
        List<Saf.Ent> src = new ArrayList<Saf.Ent>();
        long total = 0;
        for (int i = 0; i < us.length(); i++) {
            Saf.Ent e = saf.stat(Saf.parse(us.getString(i)));
            src.add(e);
            total += saf.sizeOf(e, job);
        }
        Prog p = new Prog(job.id);
        p.total = total;
        String nm = Saf.unique(saf.names(dest), name);
        Uri out = saf.createFile(dest, nm);
        boolean ok = false;
        ZipOutputStream zo = null;
        long files = 0;
        try {
            OutputStream os = saf.cr.openOutputStream(out);
            if (os == null) throw new IOException("cannot open output");
            zo = new ZipOutputStream(new BufferedOutputStream(os, 65536));
            zo.setLevel(level);
            Set<String> used = new HashSet<String>();
            for (Saf.Ent e : src) {
                p.file = e.name;
                files += addZip(zo, e, "", used, out, job, p);
            }
            zo.finish();
            zo.close();
            zo = null;
            ok = true;
        } finally {
            Hashing.closeQuiet(zo);
            if (!ok) saf.delete(out);
        }
        long size = -1;
        try { size = saf.stat(out).size; } catch (Exception ignored) { }
        return jo("uri", out.toString(), "name", nm, "size", size, "original", total, "files", files);
    }

    private Object unzip(JSONObject a, Job job) throws Exception {
        Uri zu = Saf.parse(a.getString("uri"));
        Uri dest = Saf.parse(a.getString("dest"));
        boolean sub = a.optBoolean("subfolder", true);
        JSONArray onlyArr = a.optJSONArray("only");
        Set<String> only = null;
        if (onlyArr != null) {
            only = new HashSet<String>();
            for (int i = 0; i < onlyArr.length(); i++) only.add(onlyArr.getString(i));
        }
        Saf.Ent ze = saf.stat(zu);
        Uri root = dest;
        String folderName = "";
        if (sub) {
            String base = ze.name.replaceAll("(?i)\\.zip$", "");
            if (base.length() == 0) base = "extracted";
            folderName = Saf.unique(saf.names(dest), base);
            root = saf.mkdir(dest, folderName);
        }
        Map<String, Uri> dirCache = new HashMap<String, Uri>();
        Map<String, Set<String>> nameCache = new HashMap<String, Set<String>>();
        CountIn cin = new CountIn(saf.cr.openInputStream(zu));
        ZipInputStream zin = new ZipInputStream(cin);
        Prog p = new Prog(job.id);
        p.total = Math.max(0, ze.size);
        int extracted = 0, blocked = 0, skipped = 0, execs = 0, entries = 0;
        long written = 0;
        byte[] buf = new byte[65536];
        try {
            ZipEntry en;
            while ((en = zin.getNextEntry()) != null) {
                if (job.cancelled) throw new Cancelled();
                if (++entries > ZipGuard.MAX_ENTRIES) throw new IOException("too many entries (possible archive bomb)");
                String rel = ZipGuard.sanitize(en.getName());
                if (rel == null) { blocked++; continue; }
                if (only != null && !only.contains(en.getName())) { skipped++; continue; }
                String[] segs = rel.split("/");
                if (en.isDirectory()) { saf.ensureDirs(root, segs, dirCache); continue; }
                Uri parent = segs.length > 1 ? saf.ensureDirs(root, Arrays.copyOf(segs, segs.length - 1), dirCache) : root;
                String pk = parent.toString();
                Set<String> taken = nameCache.get(pk);
                if (taken == null) { taken = saf.names(parent); nameCache.put(pk, taken); }
                String fname = Saf.unique(taken, segs[segs.length - 1]);
                Uri out = saf.createFile(parent, fname);
                taken.add(fname);
                boolean ok = false;
                OutputStream os = saf.cr.openOutputStream(out);
                long w = 0, before = cin.count;
                try {
                    int n;
                    while ((n = zin.read(buf)) > 0) {
                        if (job.cancelled) throw new Cancelled();
                        os.write(buf, 0, n);
                        w += n;
                        written += n;
                        if (written > ZipGuard.MAX_TOTAL) throw new IOException("output too large (possible archive bomb)");
                        if (ZipGuard.suspiciousRatio(w, cin.count - before)) throw new IOException("suspicious compression ratio (possible archive bomb)");
                        p.done = cin.count;
                        p.file = rel;
                        p.add(0);
                    }
                    os.flush();
                    ok = true;
                } finally {
                    Hashing.closeQuiet(os);
                    if (!ok) saf.delete(out);
                }
                extracted++;
                if (ZipGuard.isExecutable(fname)) execs++;
            }
        } finally { Hashing.closeQuiet(zin); }
        return jo("extracted", extracted, "blocked", blocked, "skipped", skipped, "executables", execs, "bytes", written, "folder", folderName);
    }

    // ---------------------------------------------------------------- viewers and info

    private Object text(JSONObject a) throws Exception {
        Uri u = Saf.parse(a.getString("uri"));
        int max = Math.min(a.optInt("max", 524288), 2 * 1024 * 1024);
        InputStream in = saf.cr.openInputStream(u);
        byte[] b = new byte[max + 1];
        int len = 0, n;
        try {
            while (len < b.length && (n = in.read(b, len, b.length - len)) > 0) len += n;
        } finally { Hashing.closeQuiet(in); }
        boolean trunc = len > max;
        if (trunc) len = max;
        for (int i = 0; i < Math.min(len, 4096); i++) if (b[i] == 0 && !(len > 1 && (b[0] & 255) == 0xFF && (b[1] & 255) == 0xFE)) return jo("binary", true, "size", len);
        String enc = "UTF-8";
        int off = 0;
        String text = null;
        if (len >= 3 && (b[0] & 255) == 0xEF && (b[1] & 255) == 0xBB && (b[2] & 255) == 0xBF) off = 3;
        else if (len >= 2 && (b[0] & 255) == 0xFF && (b[1] & 255) == 0xFE) { enc = "UTF-16LE"; off = 2; }
        else if (len >= 2 && (b[0] & 255) == 0xFE && (b[1] & 255) == 0xFF) { enc = "UTF-16BE"; off = 2; }
        if (enc.startsWith("UTF-16")) text = new String(b, off, len - off, Charset.forName(enc));
        else {
            CharsetDecoder d = UTF8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
            CharBuffer cb = CharBuffer.allocate(len + 1);
            CoderResult r = d.decode(ByteBuffer.wrap(b, off, len - off), cb, !trunc);
            if (r.isError()) {
                try { enc = "windows-1256"; text = new String(b, off, len - off, Charset.forName(enc)); }
                catch (Exception e) { enc = "ISO-8859-1"; text = new String(b, off, len - off, Charset.forName(enc)); }
            } else { cb.flip(); text = cb.toString(); }
        }
        return jo("text", text, "enc", enc, "truncated", trunc);
    }

    private Object apkInfo(JSONObject a) throws Exception {
        Uri u = Saf.parse(a.getString("uri"));
        File f = File.createTempFile("apk", ".apk", act.getCacheDir());
        try {
            InputStream in = saf.cr.openInputStream(u);
            FileOutputStream out = new FileOutputStream(f);
            try { saf.copyStream(in, out, null, null); } finally { Hashing.closeQuiet(in); Hashing.closeQuiet(out); }
            PackageManager pm = act.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo pi = pm.getPackageArchiveInfo(f.getPath(), flags | PackageManager.GET_PERMISSIONS);
            if (pi == null) throw new IOException("not a valid APK");
            pi.applicationInfo.sourceDir = f.getPath();
            pi.applicationInfo.publicSourceDir = f.getPath();
            String label = String.valueOf(pm.getApplicationLabel(pi.applicationInfo));
            byte[] cert = null;
            if (Build.VERSION.SDK_INT >= 28) {
                if (pi.signingInfo != null && pi.signingInfo.getApkContentsSigners().length > 0) cert = pi.signingInfo.getApkContentsSigners()[0].toByteArray();
            } else if (pi.signatures != null && pi.signatures.length > 0) {
                Signature s = pi.signatures[0];
                cert = s.toByteArray();
            }
            String fp = cert == null ? "" : Hashing.hex(MessageDigest.getInstance("SHA-256").digest(cert));
            long vc = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            return jo("package", pi.packageName, "label", label, "version", pi.versionName == null ? "" : pi.versionName,
                "versionCode", vc, "cert", fp, "permissions", pi.requestedPermissions == null ? 0 : pi.requestedPermissions.length);
        } finally { f.delete(); }
    }

    private Object pdfInfo(JSONObject a) throws Exception {
        ParcelFileDescriptor pfd = saf.cr.openFileDescriptor(Saf.parse(a.getString("uri")), "r");
        if (pfd == null) throw new IOException("cannot open");
        PdfRenderer r = new PdfRenderer(pfd);
        try { return jo("pages", r.getPageCount()); } finally { r.close(); pfd.close(); }
    }

    // ---------------------------------------------------------------- intents

    private void share(final JSONObject a) throws Exception {
        final JSONArray us = a.getJSONArray("uris");
        if (us.length() == 0) return;
        act.runOnUiThread(new Runnable() {
            public void run() {
                try {
                    ArrayList<Uri> list = new ArrayList<Uri>();
                    for (int i = 0; i < us.length(); i++) list.add(Saf.parse(us.getString(i)));
                    Intent it = new Intent(list.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
                    String mime = a.optString("mime", "*/*");
                    it.setType(list.size() == 1 ? mime : "*/*");
                    if (list.size() == 1) it.putExtra(Intent.EXTRA_STREAM, list.get(0));
                    else it.putParcelableArrayListExtra(Intent.EXTRA_STREAM, list);
                    ClipData cd = ClipData.newRawUri("", list.get(0));
                    for (int i = 1; i < list.size(); i++) cd.addItem(new ClipData.Item(list.get(i)));
                    it.setClipData(cd);
                    it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    act.startActivity(Intent.createChooser(it, null));
                } catch (Exception e) { /* provider refused to share */ }
            }
        });
    }

    private void open(final JSONObject a) throws Exception {
        final Uri u = Saf.parse(a.getString("uri"));
        final String mime = a.optString("mime", "*/*");
        act.runOnUiThread(new Runnable() {
            public void run() {
                try {
                    Intent it = new Intent(Intent.ACTION_VIEW);
                    it.setDataAndType(u, mime.length() == 0 ? "*/*" : mime);
                    it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    act.startActivity(Intent.createChooser(it, null));
                } catch (Exception e) { /* no app can open it */ }
            }
        });
    }

    private void shareText(final String text) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                Intent it = new Intent(Intent.ACTION_SEND);
                it.setType("text/plain");
                it.putExtra(Intent.EXTRA_TEXT, text);
                act.startActivity(Intent.createChooser(it, null));
            }
        });
    }

    // ---------------------------------------------------------------- vault

    private Object vaultOp(String op, JSONObject a, Job job) throws Exception {
        if (op.equals("vaultStatus")) return jo("exists", vault.exists(), "unlocked", vault.unlocked());
        if (op.equals("vaultCreate")) { vault.create(a.getString("pw").toCharArray()); return Boolean.TRUE; }
        if (op.equals("vaultUnlock")) { vault.unlock(a.getString("pw").toCharArray()); return Boolean.TRUE; }
        if (op.equals("vaultLock")) { vault.lock(); return Boolean.TRUE; }
        if (op.equals("vaultAuto")) { vaultAuto = a.optBoolean("on", true); return Boolean.TRUE; }
        if (op.equals("vaultList")) return vault.list();
        if (op.equals("vaultDelete")) {
            JSONArray ids = a.getJSONArray("ids");
            for (int i = 0; i < ids.length(); i++) vault.remove(ids.getString(i));
            return Boolean.TRUE;
        }
        if (op.equals("vaultImport")) {
            JSONArray us = a.getJSONArray("uris");
            boolean del = a.optBoolean("deleteOriginal", false);
            JSONArray failed = new JSONArray();
            int ok = 0;
            Prog p = new Prog(job.id);
            p.items = us.length();
            for (int i = 0; i < us.length(); i++) {
                Uri u = Saf.parse(us.getString(i));
                p.itemsDone = i;
                try {
                    Saf.Ent e = saf.stat(u);
                    p.file = e.name;
                    p.push();
                    InputStream in = saf.cr.openInputStream(u);
                    try { vault.add(e.name, Saf.mimeFor(e.name), in, job, p); } finally { Hashing.closeQuiet(in); }
                    ok++;
                    if (del) saf.delete(u);
                } catch (Cancelled c) { throw c; } catch (Exception ex) { failed.put(jo("uri", us.getString(i), "error", msg(ex))); }
            }
            return jo("ok", ok, "failed", failed);
        }
        if (op.equals("vaultExport")) {
            Uri dest = Saf.parse(a.getString("dest"));
            String id = a.getString("id");
            String name = Saf.unique(saf.names(dest), vault.nameOf(id));
            Uri out = saf.createFile(dest, name);
            boolean ok = false;
            OutputStream os = saf.cr.openOutputStream(out);
            try { vault.export(id, os, job, null); ok = true; } finally { Hashing.closeQuiet(os); if (!ok) saf.delete(out); }
            return jo("name", name);
        }
        throw new IllegalArgumentException("unknown op " + op);
    }
}
