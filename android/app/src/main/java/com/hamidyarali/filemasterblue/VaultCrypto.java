package com.hamidyarali.filemasterblue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Pure-Java crypto for the private vault.
 * - Password -> 256-bit key with PBKDF2-HMAC-SHA256.
 * - Small blobs: AES-256-GCM (random 96-bit IV prepended).
 * - Files: chunked AES-256-GCM (64 KiB). Every chunk has a counter nonce and the AAD
 *   marks the final chunk, so reordering and truncation are detected.
 */
final class VaultCrypto {
    private VaultCrypto() {}

    static final int CHUNK = 65536;
    static final int TAG_BITS = 128;
    static final byte[] MAGIC = {'F', 'M', 'B', '1'};
    private static final SecureRandom RNG = new SecureRandom();
    private static final Charset UTF8 = Charset.forName("UTF-8");

    static byte[] random(int n) { byte[] b = new byte[n]; RNG.nextBytes(b); return b; }

    static byte[] pbkdf2(char[] password, byte[] salt, int iterations) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(new String(password).getBytes(UTF8), "HmacSHA256"));
        mac.update(salt);
        mac.update(new byte[]{0, 0, 0, 1});
        byte[] u = mac.doFinal();
        byte[] t = u.clone();
        for (int i = 1; i < iterations; i++) {
            u = mac.doFinal(u);
            for (int j = 0; j < t.length; j++) t[j] ^= u[j];
        }
        return t;
    }

    static byte[] seal(byte[] key, byte[] plain, byte[] aad) throws GeneralSecurityException {
        byte[] iv = random(12);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG_BITS, iv));
        if (aad != null) c.updateAAD(aad);
        byte[] ct = c.doFinal(plain);
        byte[] out = new byte[12 + ct.length];
        System.arraycopy(iv, 0, out, 0, 12);
        System.arraycopy(ct, 0, out, 12, ct.length);
        return out;
    }

    static byte[] open(byte[] key, byte[] blob, byte[] aad) throws GeneralSecurityException {
        if (blob.length < 12 + 16) throw new GeneralSecurityException("short blob");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG_BITS, blob, 0, 12));
        if (aad != null) c.updateAAD(aad);
        return c.doFinal(blob, 12, blob.length - 12);
    }

    private static byte[] nonce(long counter) {
        byte[] n = new byte[12];
        for (int i = 0; i < 8; i++) n[11 - i] = (byte) (counter >>> (8 * i));
        return n;
    }

    private static Cipher chunkCipher(int mode, byte[] key, long ctr, boolean last) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG_BITS, nonce(ctr)));
        c.updateAAD(new byte[]{(byte) (last ? 1 : 0)});
        return c;
    }

    private static int readFully(InputStream in, byte[] b) throws IOException {
        int t = 0, n;
        while (t < b.length && (n = in.read(b, t, b.length - t)) > 0) t += n;
        return t;
    }

    /** Encrypts the stream. Returns the number of plaintext bytes processed. */
    static long encrypt(InputStream in, OutputStream out, byte[] fileKey, CancelFlag cancel, Tick tick) throws IOException, GeneralSecurityException {
        out.write(MAGIC);
        byte[] cur = new byte[CHUNK];
        int curLen = readFully(in, cur);
        long ctr = 0, total = 0;
        while (true) {
            byte[] nxt = new byte[CHUNK];
            int nxtLen = curLen == CHUNK ? readFully(in, nxt) : 0;
            boolean last = nxtLen == 0;
            Cipher c = chunkCipher(Cipher.ENCRYPT_MODE, fileKey, ctr++, last);
            byte[] ct = c.doFinal(cur, 0, curLen);
            out.write(new byte[]{(byte) (ct.length >>> 24), (byte) (ct.length >>> 16), (byte) (ct.length >>> 8), (byte) ct.length});
            out.write(ct);
            total += curLen;
            if (tick != null) tick.add(curLen);
            if (cancel != null && cancel.is()) throw new Cancelled();
            if (last) break;
            cur = nxt;
            curLen = nxtLen;
        }
        out.flush();
        return total;
    }

    /** Streaming decrypting view of an encrypted file. Throws IOException on tampering. */
    static InputStream decrypt(InputStream in, byte[] fileKey) throws IOException {
        byte[] m = new byte[4];
        if (readFully(in, m) != 4 || !java.util.Arrays.equals(m, MAGIC)) throw new IOException("bad vault file");
        return new DecryptStream(in, fileKey);
    }

    private static final class DecryptStream extends InputStream {
        private final InputStream in;
        private final byte[] key;
        private long ctr = 0;
        private byte[] buf = new byte[0];
        private int pos = 0;
        private boolean done = false;
        private int pending = -2;

        DecryptStream(InputStream in, byte[] key) { this.in = in; this.key = key; }

        private boolean fill() throws IOException {
            if (done) return false;
            int b0 = pending != -2 ? pending : in.read();
            if (b0 == -1) { done = true; if (ctr == 0) throw new IOException("empty vault file"); return false; }
            byte[] rest = new byte[3];
            if (readFully(in, rest) != 3) throw new IOException("truncated");
            int len = (b0 << 24) | ((rest[0] & 255) << 16) | ((rest[1] & 255) << 8) | (rest[2] & 255);
            if (len < 16 || len > CHUNK + 16) throw new IOException("bad chunk");
            byte[] ct = new byte[len];
            if (readFully(in, ct) != len) throw new IOException("truncated");
            pending = in.read();
            boolean last = pending == -1;
            try {
                buf = chunkCipher(Cipher.DECRYPT_MODE, key, ctr++, last).doFinal(ct);
            } catch (GeneralSecurityException e) {
                throw new IOException("integrity check failed");
            }
            pos = 0;
            if (last) done = true;
            return true;
        }

        @Override public int read() throws IOException {
            while (pos >= buf.length) if (!fill()) return -1;
            return buf[pos++] & 255;
        }

        @Override public int read(byte[] b, int off, int len) throws IOException {
            while (pos >= buf.length) if (!fill()) return -1;
            int n = Math.min(len, buf.length - pos);
            System.arraycopy(buf, pos, b, off, n);
            pos += n;
            return n;
        }

        @Override public void close() throws IOException { in.close(); }
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = in.read(b)) > 0) o.write(b, 0, n);
        return o.toByteArray();
    }
}
