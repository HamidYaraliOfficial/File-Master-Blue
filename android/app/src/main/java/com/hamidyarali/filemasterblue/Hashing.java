package com.hamidyarali.filemasterblue;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;

/** Thrown when the user cancels a running job. */
class Cancelled extends RuntimeException {
    Cancelled() { super("cancelled"); }
}

/** Progress callback: number of bytes just processed. */
interface Tick { void add(long n); }

/** Cancellation probe. */
interface CancelFlag { boolean is(); }

/** Streaming digests: never loads a whole file into RAM. */
final class Hashing {
    private Hashing() {}

    static String hex(byte[] b) {
        char[] d = "0123456789abcdef".toCharArray();
        char[] o = new char[b.length * 2];
        for (int i = 0; i < b.length; i++) {
            o[i * 2] = d[(b[i] >> 4) & 15];
            o[i * 2 + 1] = d[b[i] & 15];
        }
        return new String(o);
    }

    /** Full-stream digest. algo: SHA-256, SHA-1 or MD5. */
    static String digest(InputStream in, String algo, CancelFlag c, Tick t) throws Exception {
        MessageDigest md = MessageDigest.getInstance(algo);
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) {
            if (c != null && c.is()) throw new Cancelled();
            md.update(buf, 0, n);
            if (t != null) t.add(n);
        }
        return hex(md.digest());
    }

    /** SHA-256 of the first {@code max} bytes (cheap pre-filter for duplicates). */
    static String head(InputStream in, int max) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[8192];
        int left = max, n;
        while (left > 0 && (n = in.read(buf, 0, Math.min(buf.length, left))) > 0) {
            md.update(buf, 0, n);
            left -= n;
        }
        return hex(md.digest());
    }

    static void closeQuiet(java.io.Closeable c) {
        if (c != null) try { c.close(); } catch (IOException ignored) { }
    }
}
