package com.hamidyarali.filemasterblue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Random;

/** Plain-JVM tests for the pure-Java core (no Android needed). Run: node scripts/run-unit-tests.mjs */
public class CoreTests {
    static int pass = 0, fail = 0;

    static void check(String name, boolean ok) {
        if (ok) pass++; else { fail++; System.out.println("FAIL: " + name); }
    }

    static byte[] enc(byte[] plain, byte[] key) throws Exception {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        VaultCrypto.encrypt(new ByteArrayInputStream(plain), o, key, null, null);
        return o.toByteArray();
    }

    static byte[] dec(byte[] ct, byte[] key) throws Exception {
        return VaultCrypto.readAll(VaultCrypto.decrypt(new ByteArrayInputStream(ct), key));
    }

    public static void main(String[] a) throws Exception {
        // PBKDF2-HMAC-SHA256 vectors (verified with Python hashlib)
        check("pbkdf2 c=1", Hashing.hex(VaultCrypto.pbkdf2("password".toCharArray(), "salt".getBytes(), 1)).equals("120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"));
        check("pbkdf2 c=2", Hashing.hex(VaultCrypto.pbkdf2("password".toCharArray(), "salt".getBytes(), 2)).equals("ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"));
        check("pbkdf2 c=4096", Hashing.hex(VaultCrypto.pbkdf2("password".toCharArray(), "salt".getBytes(), 4096)).equals("c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"));

        // streaming SHA-256
        check("sha256 abc", Hashing.digest(new ByteArrayInputStream("abc".getBytes()), "SHA-256", null, null).equals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
        check("head hash equals full for short", Hashing.head(new ByteArrayInputStream("abc".getBytes()), 65536).equals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));

        // vault file crypto: sizes around the chunk boundary
        byte[] key = VaultCrypto.random(32);
        Random rnd = new Random(7);
        int[] sizes = {0, 1, 100, VaultCrypto.CHUNK - 1, VaultCrypto.CHUNK, VaultCrypto.CHUNK + 1, VaultCrypto.CHUNK * 3, VaultCrypto.CHUNK * 3 + 17};
        for (int s : sizes) {
            byte[] p = new byte[s];
            rnd.nextBytes(p);
            byte[] c = enc(p, key);
            check("roundtrip " + s, Arrays.equals(p, dec(c, key)));
            check("ciphertext differs " + s, s < 16 || !Arrays.equals(Arrays.copyOfRange(c, 8, 8 + Math.min(16, s)), Arrays.copyOf(p, Math.min(16, s))));
        }
        byte[] p = new byte[VaultCrypto.CHUNK * 2 + 5];
        rnd.nextBytes(p);
        byte[] c = enc(p, key);

        byte[] bad = c.clone();
        bad[bad.length / 2] ^= 1;
        boolean threw = false;
        try { dec(bad, key); } catch (IOException e) { threw = true; }
        check("tamper detected", threw);

        threw = false;
        try { dec(enc(p, key), VaultCrypto.random(32)); } catch (IOException e) { threw = true; }
        check("wrong key rejected", threw);

        // truncate exactly one chunk at the end: must be detected (final-chunk flag in AAD)
        int firstChunk = 4 + 4 + VaultCrypto.CHUNK + 16;
        int secondChunk = 4 + VaultCrypto.CHUNK + 16;
        byte[] cut = Arrays.copyOf(c, 4 + firstChunk - 4 + secondChunk);
        threw = false;
        try { dec(cut, key); } catch (IOException e) { threw = true; }
        check("truncation detected", threw);

        // reordering chunks must fail
        byte[] sw = c.clone();
        System.arraycopy(c, 4, sw, 4 + secondChunk, secondChunk);
        System.arraycopy(c, 4 + secondChunk, sw, 4, secondChunk);
        threw = false;
        try { dec(sw, key); } catch (IOException e) { threw = true; }
        check("reorder detected", threw);

        // seal/open (index blobs)
        byte[] blob = VaultCrypto.seal(key, "hello".getBytes(), "aad".getBytes());
        check("seal/open", new String(VaultCrypto.open(key, blob, "aad".getBytes())).equals("hello"));
        threw = false;
        try { VaultCrypto.open(key, blob, "other".getBytes()); } catch (Exception e) { threw = true; }
        check("aad bound", threw);

        // Zip-Slip and friends
        check("plain path", "a/b.txt".equals(ZipGuard.sanitize("a/b.txt")));
        check("collapse", "a/b".equals(ZipGuard.sanitize("a//./b/")));
        check("backslash", "a/b".equals(ZipGuard.sanitize("a\\b")));
        check("farsi name", "پوشه/فایل.txt".equals(ZipGuard.sanitize("پوشه/فایل.txt")));
        String[] evil = {"../x", "a/../../x", "/etc/passwd", "C:/x", "c:\\x", "..\\..\\x", "a/..", "..", "a\0b", ".", "", "a/\u0001"};
        for (String e : evil) check("blocks " + e.replace("\0", "NUL"), ZipGuard.sanitize(e) == null);
        check("long segment blocked", ZipGuard.sanitize(new String(new char[300]).replace('\0', 'x')) == null);
        check("exec flag", ZipGuard.isExecutable("Setup.EXE") && ZipGuard.isExecutable("a.apk") && !ZipGuard.isExecutable("a.txt"));
        check("bomb ratio", ZipGuard.suspiciousRatio(200L << 20, 100 << 10) && !ZipGuard.suspiciousRatio(200L << 20, 150L << 20) && !ZipGuard.suspiciousRatio(1 << 20, 1));

        // dHash
        int[] g = new int[72];
        for (int y = 0; y < 8; y++) for (int x = 0; x < 9; x++) g[y * 9 + x] = x * 28;
        long h0 = DHash.hash(g);
        int[] g2 = new int[72];
        for (int i = 0; i < 72; i++) g2[i] = Math.min(255, g[i] + 20);
        check("dhash brightness stable", DHash.dist(h0, DHash.hash(g2)) == 0);
        int[] g3 = new int[72];
        for (int y = 0; y < 8; y++) for (int x = 0; x < 9; x++) g3[y * 9 + x] = 255 - x * 28;
        check("dhash inverse far", DHash.dist(h0, DHash.hash(g3)) == 64);
        check("gray", DHash.gray(0xFFFFFFFF) == 255 && DHash.gray(0xFF000000) == 0);

        System.out.println("passed=" + pass + " failed=" + fail);
        System.exit(fail == 0 ? 0 : 1);
    }
}
