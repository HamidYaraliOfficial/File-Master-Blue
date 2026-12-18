package com.hamidyarali.filemasterblue;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.webkit.MimeTypeMap;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Storage Access Framework helper: every file operation goes through documents the user granted. */
final class Saf {
    static final String[] COLS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_FLAGS
    };

    final ContentResolver cr;

    Saf(Context c) { cr = c.getContentResolver(); }

    static final class Ent {
        Uri uri;
        String id, name, mime;
        long size, mtime;
        int flags;
        boolean dir;
    }

    static Uri doc(Uri base, String id) { return DocumentsContract.buildDocumentUriUsingTree(base, id); }

    static Uri tree(Uri any) {
        return new Uri.Builder().scheme("content").authority(any.getAuthority())
            .appendPath("tree").appendPath(DocumentsContract.getTreeDocumentId(any)).build();
    }

    static Uri parse(String s) {
        Uri u = Uri.parse(s);
        if (!"content".equals(u.getScheme())) throw new IllegalArgumentException("unsupported uri");
        return u;
    }

    static String mimeFor(String name) {
        int d = name.lastIndexOf('.');
        if (d < 0 || d == name.length() - 1) return "application/octet-stream";
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(d + 1).toLowerCase(Locale.ROOT));
        return m == null ? "application/octet-stream" : m;
    }

    private Ent ent(Uri base, Cursor c) {
        Ent e = new Ent();
        e.id = c.getString(0);
        e.name = c.getString(1);
        e.mime = c.getString(2);
        e.size = c.isNull(3) ? -1 : c.getLong(3);
        e.mtime = c.isNull(4) ? 0 : c.getLong(4);
        e.flags = c.isNull(5) ? 0 : c.getInt(5);
        e.dir = Document.MIME_TYPE_DIR.equals(e.mime);
        e.uri = doc(base, e.id);
        if (e.name == null) e.name = e.id;
        return e;
    }

    List<Ent> list(Uri dir) {
        List<Ent> out = new ArrayList<Ent>();
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(dir, DocumentsContract.getDocumentId(dir));
        Cursor c = cr.query(kids, COLS, null, null, null);
        if (c == null) return out;
        try {
            while (c.moveToNext()) out.add(ent(dir, c));
        } finally {
            c.close();
        }
        return out;
    }

    Ent stat(Uri u) throws FileNotFoundException {
        Cursor c = cr.query(u, COLS, null, null, null);
        try {
            if (c != null && c.moveToFirst()) return ent(u, c);
        } finally {
            if (c != null) c.close();
        }
        throw new FileNotFoundException(u.toString());
    }

    Set<String> names(Uri dir) {
        Set<String> s = new HashSet<String>();
        for (Ent e : list(dir)) s.add(e.name);
        return s;
    }

    static String unique(Set<String> taken, String name) {
        if (!taken.contains(name)) return name;
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; ; i++) {
            String c = base + " (" + i + ")" + ext;
            if (!taken.contains(c)) return c;
        }
    }

    Uri mkdir(Uri parent, String name) throws IOException {
        Uri u = DocumentsContract.createDocument(cr, parent, Document.MIME_TYPE_DIR, name);
        if (u == null) throw new IOException("cannot create folder");
        return u;
    }

    Uri createFile(Uri parent, String name) throws IOException {
        Uri u = DocumentsContract.createDocument(cr, parent, mimeFor(name), name);
        if (u == null) throw new IOException("cannot create file");
        return u;
    }

    boolean delete(Uri u) {
        try {
            return DocumentsContract.deleteDocument(cr, u);
        } catch (FileNotFoundException e) {
            return false;
        }
    }

    Uri rename(Uri u, String name) throws IOException {
        Uri r = DocumentsContract.renameDocument(cr, u, name);
        if (r == null) throw new IOException("rename failed");
        return r;
    }

    /** Creates (or reuses) nested folders below {@code root}; returns the deepest folder. */
    Uri ensureDirs(Uri root, String[] segments, java.util.Map<String, Uri> cache) throws IOException {
        Uri cur = root;
        StringBuilder key = new StringBuilder();
        for (String seg : segments) {
            key.append('/').append(seg);
            Uri hit = cache.get(key.toString());
            if (hit != null) { cur = hit; continue; }
            Uri found = null;
            for (Ent e : list(cur)) if (e.dir && e.name.equals(seg)) { found = e.uri; break; }
            if (found == null) found = mkdir(cur, seg);
            cache.put(key.toString(), found);
            cur = found;
        }
        return cur;
    }

    long copyStream(InputStream in, OutputStream out, CancelFlag c, Tick t) throws IOException {
        byte[] b = new byte[131072];
        int n;
        long total = 0;
        while ((n = in.read(b)) > 0) {
            if (c != null && c.is()) throw new Cancelled();
            out.write(b, 0, n);
            total += n;
            if (t != null) t.add(n);
        }
        out.flush();
        return total;
    }

    Uri copyFile(Ent src, Uri destDir, Set<String> taken, CancelFlag c, Tick t) throws IOException {
        String name = unique(taken, src.name);
        Uri dst = createFile(destDir, name);
        boolean ok = false;
        InputStream in = null;
        OutputStream out = null;
        try {
            in = cr.openInputStream(src.uri);
            out = cr.openOutputStream(dst);
            if (in == null || out == null) throw new IOException("cannot open");
            copyStream(in, out, c, t);
            ok = true;
            taken.add(name);
            return dst;
        } finally {
            Hashing.closeQuiet(in);
            Hashing.closeQuiet(out);
            if (!ok) delete(dst);
        }
    }

    static boolean isInside(Ent dir, Uri candidate) {
        if (!dir.uri.getAuthority().equals(candidate.getAuthority())) return false;
        String a = DocumentsContract.getDocumentId(dir.uri);
        String b = DocumentsContract.getDocumentId(candidate);
        return b.equals(a) || b.startsWith(a.endsWith("/") ? a : a + "/");
    }

    Uri copyTree(Ent dir, Uri destDir, Set<String> taken, CancelFlag c, Tick t) throws IOException {
        if (isInside(dir, destDir)) throw new IOException("cannot copy a folder into itself");
        String name = unique(taken, dir.name);
        Uri nd = mkdir(destDir, name);
        taken.add(name);
        Set<String> inner = new HashSet<String>();
        for (Ent e : list(dir.uri)) {
            if (c != null && c.is()) throw new Cancelled();
            if (e.dir) copyTree(e, nd, inner, c, t);
            else copyFile(e, nd, inner, c, t);
        }
        return nd;
    }

    long sizeOf(Ent e, CancelFlag c) {
        if (!e.dir) return Math.max(0, e.size);
        long s = 0;
        for (Ent k : list(e.uri)) {
            if (c != null && c.is()) throw new Cancelled();
            s += sizeOf(k, c);
        }
        return s;
    }
}
