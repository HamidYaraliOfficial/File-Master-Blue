package com.hamidyarali.filemasterblue;

import android.content.Context;
import android.util.Base64;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Private vault kept in the app's private storage.
 * Layout: meta.json (salt, iterations, password check), index.enc (encrypted list with per-file keys),
 * data/&lt;id&gt;.bin (chunked AES-GCM). Deleting an entry removes its key, so the data becomes unreadable
 * even where flash storage cannot be reliably overwritten.
 */
final class VaultStore {
    static final int ITER = 120000;
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final byte[] AAD_META = "fmb-meta".getBytes(UTF8);
    private static final byte[] AAD_INDEX = "fmb-index".getBytes(UTF8);

    private final File dir, data, meta, index;
    private byte[] master;

    VaultStore(Context c) {
        dir = new File(c.getFilesDir(), "vault");
        data = new File(dir, "data");
        meta = new File(dir, "meta.json");
        index = new File(dir, "index.enc");
    }

    synchronized boolean exists() { return meta.exists(); }
    synchronized boolean unlocked() { return master != null; }

    synchronized void create(char[] pw) throws Exception {
        if (exists()) throw new IllegalStateException("vault exists");
        data.mkdirs();
        byte[] salt = VaultCrypto.random(16);
        byte[] key = VaultCrypto.pbkdf2(pw, salt, ITER);
        JSONObject m = new JSONObject();
        m.put("v", 1);
        m.put("iter", ITER);
        m.put("salt", Base64.encodeToString(salt, Base64.NO_WRAP));
        m.put("check", Base64.encodeToString(VaultCrypto.seal(key, "FMB-OK".getBytes(UTF8), AAD_META), Base64.NO_WRAP));
        master = key;
        writeAtomic(meta, m.toString().getBytes(UTF8));
        saveIndex(new JSONArray());
    }

    synchronized void unlock(char[] pw) throws Exception {
        JSONObject m = new JSONObject(new String(readFile(meta), UTF8));
        byte[] salt = Base64.decode(m.getString("salt"), Base64.NO_WRAP);
        byte[] key = VaultCrypto.pbkdf2(pw, salt, m.getInt("iter"));
        try {
            byte[] ok = VaultCrypto.open(key, Base64.decode(m.getString("check"), Base64.NO_WRAP), AAD_META);
            if (!new String(ok, UTF8).equals("FMB-OK")) throw new SecurityException("wrong password");
        } catch (java.security.GeneralSecurityException e) {
            throw new SecurityException("wrong password");
        }
        master = key;
    }

    synchronized void lock() {
        if (master != null) java.util.Arrays.fill(master, (byte) 0);
        master = null;
    }

    private JSONArray loadIndex() throws Exception {
        if (master == null) throw new SecurityException("locked");
        if (!index.exists()) return new JSONArray();
        return new JSONArray(new String(VaultCrypto.open(master, readFile(index), AAD_INDEX), UTF8));
    }

    private void saveIndex(JSONArray a) throws Exception {
        writeAtomic(index, VaultCrypto.seal(master, a.toString().getBytes(UTF8), AAD_INDEX));
    }

    /** Entries without their keys. */
    synchronized JSONArray list() throws Exception {
        JSONArray src = loadIndex(), out = new JSONArray();
        for (int i = 0; i < src.length(); i++) {
            JSONObject o = new JSONObject(src.getJSONObject(i).toString());
            o.remove("fk");
            out.put(o);
        }
        return out;
    }

    synchronized JSONObject add(String name, String mime, InputStream in, CancelFlag c, Tick t) throws Exception {
        JSONArray idx = loadIndex();
        String id = Hashing.hex(VaultCrypto.random(12));
        byte[] fk = VaultCrypto.random(32);
        File tmp = new File(data, id + ".tmp"), fin = new File(data, id + ".bin");
        data.mkdirs();
        long size;
        FileOutputStream out = new FileOutputStream(tmp);
        boolean ok = false;
        try {
            size = VaultCrypto.encrypt(in, out, fk, c, t);
            out.getFD().sync();
            ok = true;
        } finally {
            out.close();
            if (!ok) tmp.delete();
        }
        if (!tmp.renameTo(fin)) { tmp.delete(); throw new IOException("rename failed"); }
        JSONObject o = new JSONObject();
        o.put("id", id);
        o.put("name", name);
        o.put("mime", mime);
        o.put("size", size);
        o.put("added", System.currentTimeMillis());
        o.put("fk", Base64.encodeToString(fk, Base64.NO_WRAP));
        idx.put(o);
        saveIndex(idx);
        o.remove("fk");
        return o;
    }

    private JSONObject find(JSONArray idx, String id) throws JSONException {
        for (int i = 0; i < idx.length(); i++) if (idx.getJSONObject(i).getString("id").equals(id)) return idx.getJSONObject(i);
        throw new IllegalArgumentException("not found");
    }

    /** Streaming plaintext view; nothing is written to disk. */
    synchronized InputStream open(String id, String[] mimeOut) throws Exception {
        JSONObject e = find(loadIndex(), id);
        byte[] fk = Base64.decode(e.getString("fk"), Base64.NO_WRAP);
        if (mimeOut != null) mimeOut[0] = e.optString("mime", "application/octet-stream");
        return VaultCrypto.decrypt(new FileInputStream(new File(data, id + ".bin")), fk);
    }

    synchronized String nameOf(String id) throws Exception { return find(loadIndex(), id).getString("name"); }

    synchronized void export(String id, OutputStream out, CancelFlag c, Tick t) throws Exception {
        InputStream in = open(id, null);
        try {
            byte[] b = new byte[65536];
            int n;
            while ((n = in.read(b)) > 0) {
                if (c != null && c.is()) throw new Cancelled();
                out.write(b, 0, n);
                if (t != null) t.add(n);
            }
            out.flush();
        } finally {
            in.close();
        }
    }

    synchronized void remove(String id) throws Exception {
        JSONArray idx = loadIndex(), keep = new JSONArray();
        for (int i = 0; i < idx.length(); i++) if (!idx.getJSONObject(i).getString("id").equals(id)) keep.put(idx.getJSONObject(i));
        saveIndex(keep);                       // key is gone first -> data unreadable
        new File(data, id + ".bin").delete();
    }

    private static byte[] readFile(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try { return VaultCrypto.readAll(in); } finally { in.close(); }
    }

    private static void writeAtomic(File f, byte[] b) throws IOException {
        File tmp = new File(f.getPath() + ".tmp");
        FileOutputStream o = new FileOutputStream(tmp);
        try { o.write(b); o.getFD().sync(); } finally { o.close(); }
        if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw new IOException("write failed"); }
    }
}
