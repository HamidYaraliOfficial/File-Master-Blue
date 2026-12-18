package com.hamidyarali.filemasterblue;

import java.util.Locale;

/** Pure-Java safety rules for archive extraction (Zip-Slip, bombs, executables). */
final class ZipGuard {
    private ZipGuard() {}

    static final int MAX_ENTRIES = 50000;
    static final long MAX_TOTAL = 8L * 1024 * 1024 * 1024;     // 8 GB of output
    static final long RATIO_CHECK_FROM = 64L * 1024 * 1024;    // only judge ratio after 64 MB
    static final int MAX_RATIO = 300;                          // uncompressed : compressed

    /**
     * Returns a safe relative path using '/' separators, or null if the name is
     * dangerous (absolute path, drive letter, "..", control characters, overlong segment).
     */
    static String sanitize(String raw) {
        if (raw == null || raw.length() == 0) return null;
        String p = raw.replace('\\', '/');
        if (p.indexOf('\0') >= 0) return null;
        if (p.startsWith("/")) return null;
        if (p.length() >= 2 && p.charAt(1) == ':' && Character.isLetter(p.charAt(0))) return null;
        String[] seg = p.split("/");
        StringBuilder sb = new StringBuilder();
        for (String s : seg) {
            if (s.length() == 0 || s.equals(".")) continue;
            if (s.equals("..")) return null;
            for (int i = 0; i < s.length(); i++) if (s.charAt(i) < 0x20) return null;
            if (s.getBytes(java.nio.charset.Charset.forName("UTF-8")).length > 255) return null;
            if (sb.length() > 0) sb.append('/');
            sb.append(s);
        }
        return sb.length() == 0 ? null : sb.toString();
    }

    static boolean isExecutable(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        String[] x = {".apk", ".exe", ".bat", ".cmd", ".sh", ".com", ".scr", ".msi", ".dex", ".jar", ".vbs", ".ps1", ".so"};
        for (String e : x) if (n.endsWith(e)) return true;
        return false;
    }

    /** True when the written/consumed ratio looks like a decompression bomb. */
    static boolean suspiciousRatio(long written, long consumed) {
        return written > RATIO_CHECK_FROM && written / Math.max(1, consumed) > MAX_RATIO;
    }
}
